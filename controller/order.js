// Sepet, kupon, ödeme (simülasyon), biletlerim ve iptal işlemleri
const { Op } = require("sequelize");
const QRCode = require("qrcode");
const {
  sequelize, Event, Category, TicketType, Coupon, Order, Ticket,
} = require("../model");
const sale = require("../helpers/sale");
const { money, roleLabel } = require("../helpers/format");

class PurchaseError extends Error {
  constructor(message, kind = "cart") {
    super(message);
    this.kind = kind;
  }
}

// Oturumdaki sepeti veritabanındaki güncel bilgilerle yeniden hesaplar ve tüm kuralları kontrol eder.
// Hata varsa { error } döner.
async function buildCart(user, cart, { transaction } = {}) {
  if (!cart || !Array.isArray(cart.items) || !cart.items.length) return { error: "Sepetiniz boş." };

  const event = await Event.findByPk(cart.eventId, { include: [Category], transaction });
  if (!event || !event.published) return { error: "Etkinlik bulunamadı." };

  const block = sale.purchaseBlock(event, user);
  if (block) return { error: block.message, event };

  const types = await TicketType.findAll({
    where: { eventId: event.id, id: cart.items.map((i) => i.ticketTypeId) },
    transaction,
  });

  const lines = [];
  let subtotal = 0;
  let count = 0;
  for (const item of cart.items) {
    const tt = types.find((t) => t.id === item.ticketTypeId);
    if (!tt) return { error: "Geçersiz bilet türü seçildi.", event };
    if (!Number.isInteger(item.qty) || item.qty < 1) return { error: "Geçersiz bilet adedi.", event };
    if (tt.vipOnly && user.role !== "vip") {
      return { error: `"${tt.name}" biletleri yalnızca VIP üyelere özeldir.`, event };
    }
    const left = tt.capacity - tt.sold;
    if (item.qty > left) {
      return { error: left > 0 ? `"${tt.name}" için yalnızca ${left} bilet kaldı.` : `"${tt.name}" biletleri tükendi.`, event };
    }
    lines.push({ ticketType: tt, qty: item.qty, lineTotal: tt.price * item.qty });
    subtotal += tt.price * item.qty;
    count += item.qty;
  }

  const limit = sale.PER_EVENT_LIMIT[user.role] || 0;
  const already = await sale.userTicketsForEvent(user.id, event.id, transaction);
  if (already + count > limit) {
    return {
      error: `${roleLabel(user.role)} olarak bu etkinlik için en fazla ${limit} bilet alabilirsiniz. Daha önce ${already} bilet aldınız.`,
      event,
    };
  }

  let coupon = null;
  let discount = 0;
  let couponError = null;
  if (cart.couponCode) {
    const r = await sale.checkCoupon(cart.couponCode, { user, event, subtotal, transaction });
    if (r.ok) ({ coupon, discount } = r);
    else couponError = r.message;
  }

  return { event, lines, subtotal, discount, total: subtotal - discount, coupon, couponError, count, limit, already };
}

// Etkinlik sayfasındaki bilet seçimi -> sepet
exports.addToCart = async (req, res) => {
  const eventId = parseInt(req.body.eventId, 10);
  const event = await Event.findByPk(eventId);
  if (!event) {
    req.flash("danger", "Etkinlik bulunamadı.");
    return res.redirect("/etkinlikler");
  }
  // Form alanları qty[t12]=2 biçimindedir ("t" öneki, sayısal anahtarların diziye dönüşmesini önler)
  const qtyInput = req.body.qty && typeof req.body.qty === "object" && !Array.isArray(req.body.qty) ? req.body.qty : {};
  const items = Object.entries(qtyInput)
    .filter(([key]) => /^t\d+$/.test(key))
    .map(([key, q]) => ({ ticketTypeId: parseInt(key.slice(1), 10), qty: parseInt(q, 10) }))
    .filter((i) => Number.isInteger(i.ticketTypeId) && i.qty > 0);

  if (!items.length) {
    req.flash("warning", "Lütfen en az bir bilet seçin.");
    return res.redirect(`/etkinlik/${event.slug}`);
  }

  const cart = { eventId: event.id, items, couponCode: null };
  const summary = await buildCart(req.user, cart);
  if (summary.error) {
    req.flash("danger", summary.error);
    return res.redirect(`/etkinlik/${event.slug}`);
  }
  req.session.cart = cart;
  res.redirect("/odeme");
};

exports.checkout = async (req, res) => {
  const cart = req.session.cart;
  if (!cart) {
    req.flash("info", "Sepetiniz boş. Önce bir etkinlikten bilet seçin.");
    return res.redirect("/etkinlikler");
  }
  const summary = await buildCart(req.user, cart);
  if (summary.error) {
    delete req.session.cart;
    req.flash("danger", summary.error);
    return res.redirect(summary.event ? `/etkinlik/${summary.event.slug}` : "/etkinlikler");
  }
  if (summary.couponError) {
    cart.couponCode = null;
    res.locals.flash.push({ type: "warning", msg: `Kupon kaldırıldı: ${summary.couponError}` });
  }
  res.render("site/checkout", { title: "Ödeme", s: summary });
};

exports.applyCoupon = async (req, res) => {
  const cart = req.session.cart;
  if (!cart) return res.redirect("/etkinlikler");
  const code = String(req.body.code || "").trim().toUpperCase().slice(0, 40);
  if (!code) {
    req.flash("warning", "Lütfen bir kupon kodu girin.");
    return res.redirect("/odeme");
  }
  const summary = await buildCart(req.user, { ...cart, couponCode: code });
  if (summary.error) return res.redirect("/odeme");
  if (summary.couponError) {
    req.flash("danger", summary.couponError);
  } else {
    cart.couponCode = code;
    req.flash("success", `"${code}" kuponu uygulandı: ${money(summary.discount)} indirim.`);
  }
  res.redirect("/odeme");
};

exports.removeCoupon = (req, res) => {
  if (req.session.cart) req.session.cart.couponCode = null;
  req.flash("info", "Kupon kaldırıldı.");
  res.redirect("/odeme");
};

exports.cancelCart = (req, res) => {
  delete req.session.cart;
  req.flash("info", "Sepetiniz boşaltıldı.");
  res.redirect("/etkinlikler");
};

// Ödemeyi onayla (simülasyon): tüm kontroller tek bir veritabanı işlemi (transaction) içinde tekrar yapılır.
exports.confirm = async (req, res) => {
  const cart = req.session.cart;
  if (!cart) return res.redirect("/etkinlikler");

  const t = await sequelize.transaction();
  let summary;
  try {
    summary = await buildCart(req.user, cart, { transaction: t });
    if (summary.error) throw new PurchaseError(summary.error);
    if (summary.couponError) throw new PurchaseError(summary.couponError, "coupon");

    // Kontenjanı güvenli şekilde düş: yalnızca yeterli yer varsa güncellenir
    for (const line of summary.lines) {
      const [affected] = await TicketType.update(
        { sold: sequelize.literal(`sold + ${line.qty}`) },
        { where: { id: line.ticketType.id, sold: { [Op.lte]: line.ticketType.capacity - line.qty } }, transaction: t },
      );
      if (!affected) throw new PurchaseError(`"${line.ticketType.name}" için yeterli bilet kalmadı.`);
    }

    if (summary.coupon) {
      const where = { id: summary.coupon.id };
      if (summary.coupon.usageLimit !== null) where.usedCount = { [Op.lt]: summary.coupon.usageLimit };
      const [affected] = await Coupon.update({ usedCount: sequelize.literal("usedCount + 1") }, { where, transaction: t });
      if (!affected) throw new PurchaseError("Kuponun kullanım limiti az önce doldu.", "coupon");
    }

    const order = await Order.create({
      code: sale.makeCode(8, "BH-"),
      userId: req.user.id,
      eventId: summary.event.id,
      subtotal: summary.subtotal,
      discount: summary.discount,
      total: summary.total,
      couponId: summary.coupon ? summary.coupon.id : null,
      couponCode: summary.coupon ? summary.coupon.code : null,
      status: "paid",
    }, { transaction: t });

    const tickets = [];
    for (const line of summary.lines) {
      for (let i = 0; i < line.qty; i++) {
        tickets.push({ code: sale.makeCode(12), orderId: order.id, ticketTypeId: line.ticketType.id, price: line.ticketType.price });
      }
    }
    await Ticket.bulkCreate(tickets, { transaction: t });
    await t.commit();

    delete req.session.cart;
    req.flash("success", "Ödeme başarılı! Biletleriniz hazır. Girişte QR kodunuzu göstermeniz yeterli.");
    res.redirect(`/biletlerim/${order.code}`);
  } catch (err) {
    await t.rollback();
    if (!(err instanceof PurchaseError)) throw err;
    req.flash("danger", err.message);
    if (err.kind === "coupon") {
      cart.couponCode = null;
      return res.redirect("/odeme");
    }
    delete req.session.cart;
    res.redirect(summary && summary.event ? `/etkinlik/${summary.event.slug}` : "/etkinlikler");
  }
};

exports.myOrders = async (req, res) => {
  const orders = await Order.findAll({
    where: { userId: req.user.id },
    include: [{ model: Event, include: [Category] }, { model: Ticket, include: [TicketType] }],
    order: [["createdAt", "DESC"]],
  });
  res.render("site/orders", { title: "Biletlerim", orders, canCancel });
};

function canCancel(order) {
  if (order.status !== "paid") return false;
  if ((order.Tickets || []).some((t) => t.checkedInAt)) return false; // kapıda kullanılmış bilet varsa iptal yok
  return new Date(order.Event.startsAt) - Date.now() > sale.CANCEL_HOURS * 3600 * 1000;
}

exports.orderDetail = async (req, res, next) => {
  const order = await Order.findOne({
    where: { code: req.params.code },
    include: [{ model: Event, include: [Category] }, { model: Ticket, include: [TicketType] }],
    order: [[Ticket, "id", "ASC"]],
  });
  if (!order || (order.userId !== req.user.id && req.user.role !== "admin")) return next();
  const qrs = {};
  for (const ticket of order.Tickets) {
    qrs[ticket.code] = await QRCode.toDataURL(`BILETHANE:${order.code}:${ticket.code}`, { margin: 1, width: 220 });
  }
  res.render("site/order-detail", { title: `Sipariş ${order.code}`, order, qrs, cancellable: canCancel(order), CANCEL_HOURS: sale.CANCEL_HOURS });
};

exports.cancelOrder = async (req, res, next) => {
  const order = await Order.findOne({ where: { code: req.params.code, userId: req.user.id }, include: [Event, Ticket] });
  if (!order) return next();
  if (!canCancel(order)) {
    req.flash("danger", `Bu sipariş iptal edilemez. Etkinliğe ${sale.CANCEL_HOURS} saatten az kalan veya zaten iptal edilmiş siparişler iptal edilemez.`);
    return res.redirect(`/biletlerim/${order.code}`);
  }
  await sequelize.transaction(async (t) => {
    const perType = {};
    for (const ticket of order.Tickets) {
      if (ticket.status === "valid") perType[ticket.ticketTypeId] = (perType[ticket.ticketTypeId] || 0) + 1;
    }
    for (const [typeId, n] of Object.entries(perType)) {
      await TicketType.update({ sold: sequelize.literal(`sold - ${n}`) }, { where: { id: typeId }, transaction: t });
    }
    await Ticket.update({ status: "cancelled" }, { where: { orderId: order.id }, transaction: t });
    await order.update({ status: "cancelled" }, { transaction: t });
    if (order.couponId) {
      await Coupon.update({ usedCount: sequelize.literal("usedCount - 1") }, { where: { id: order.couponId, usedCount: { [Op.gt]: 0 } }, transaction: t });
    }
  });
  req.flash("success", `Siparişiniz iptal edildi. ${money(order.total)} iade edildi (simülasyon).`);
  res.redirect(`/biletlerim/${order.code}`);
};
