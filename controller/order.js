// Sepet, koltuk seçimi, kupon, sadakat puanı, ödeme (simülasyon), biletlerim, hediye, PDF, iptal ve bekleme listesi
const { Op } = require("sequelize");
const QRCode = require("qrcode");
const {
  sequelize, Event, Category, TicketType, Coupon, Order, Ticket, User, WaitlistEntry,
} = require("../model");
const sale = require("../helpers/sale");
const seats = require("../helpers/seats");
const waitlist = require("../helpers/waitlist");
const { notify } = require("../helpers/notify");
const { ticketsPdf } = require("../helpers/pdf");
const { money, roleLabel } = require("../helpers/format");

class PurchaseError extends Error {
  constructor(message, kind = "cart") {
    super(message);
    this.kind = kind;
  }
}

// Oturumdaki sepeti veritabanındaki güncel bilgilerle yeniden hesaplar ve tüm kuralları kontrol eder.
// Sıra: ara toplam -> grup indirimi -> kupon -> sadakat puanı = toplam. Hata varsa { error } döner.
async function buildCart(user, cart, { transaction } = {}) {
  if (!cart || !Array.isArray(cart.items) || !cart.items.length) return { error: "Sepetiniz boş." };

  const event = await Event.findByPk(cart.eventId, { include: [Category], transaction });
  if (!event || !event.published) return { error: "Etkinlik bulunamadı." };

  const block = sale.purchaseBlock(event, user);
  if (block) return { error: block.message, event };

  const types = await TicketType.findAll({ where: { eventId: event.id, id: cart.items.map((i) => i.ticketTypeId) }, transaction });
  const held = await waitlist.heldCounts(types.map((t) => t.id), transaction);

  const lines = [];
  let subtotal = 0;
  let count = 0;
  for (const item of cart.items) {
    const tt = types.find((t) => t.id === item.ticketTypeId);
    if (!tt) return { error: "Geçersiz bilet türü seçildi.", event };
    if (!Number.isInteger(item.qty) || item.qty < 1) return { error: "Geçersiz bilet adedi.", event };
    if (tt.vipOnly && user.role !== "vip") return { error: `"${tt.name}" biletleri yalnızca VIP üyelere özeldir.`, event };

    // Numaralı koltuklu türlerde koltuklar geçerli ve boş olmalı
    let seatList = null;
    if (seats.isSeated(tt)) {
      seatList = Array.isArray(item.seats) ? [...new Set(item.seats)] : [];
      if (!seatList.length || seatList.length !== item.qty) return { error: `"${tt.name}" için koltuk seçmelisiniz.`, event };
      if (seatList.some((s) => !seats.isValidSeat(tt, s))) return { error: "Geçersiz koltuk seçildi.", event };
      const taken = await Ticket.findAll({ where: { ticketTypeId: tt.id, status: "valid", seatLabel: seatList }, attributes: ["seatLabel"], transaction });
      if (taken.length) return { error: `${taken.map((t) => t.seatLabel).join(", ")} numaralı koltuk az önce satıldı. Lütfen başka koltuk seçin.`, event };
    }

    // Bekleme listesinden başkalarına ayrılan biletler satılamaz; kullanıcının kendi ayırması eklenir
    const ownOffer = (await waitlist.hasOffer(user.id, tt.id, transaction)) ? 1 : 0;
    const heldOthers = (held[tt.id] || 0) - ownOffer;
    const left = tt.capacity - tt.sold - heldOthers;
    if (item.qty > left) {
      return { error: left > 0 ? `"${tt.name}" için yalnızca ${left} bilet kaldı.` : `"${tt.name}" biletleri tükendi.`, event };
    }
    // Erken kuşak: ilk biletler düşük fiyattan, kalanlar normal fiyattan
    const prices = sale.linePrices(tt, item.qty);
    const lineTotal = prices.reduce((s, p) => s + p, 0);
    const earlyCount = prices.filter((p) => p !== tt.price).length;
    lines.push({ ticketType: tt, qty: item.qty, seats: seatList, heldOthers, prices, earlyCount, lineTotal });
    subtotal += lineTotal;
    count += item.qty;
  }

  const limit = sale.PER_EVENT_LIMIT[user.role] || 0;
  const already = await sale.userTicketsForEvent(user.id, event.id, transaction);
  if (already + count > limit) {
    return { error: `${roleLabel(user.role)} olarak bu etkinlik için en fazla ${limit} bilet alabilirsiniz. Daha önce ${already} bilet aldınız.`, event };
  }

  // Grup indirimi
  const groupDiscount = count >= sale.GROUP_MIN ? Math.round((subtotal * sale.GROUP_RATE) / 100) : 0;
  const afterGroup = subtotal - groupDiscount;

  // Kupon (grup indirimi düşülmüş tutar üzerinden)
  let coupon = null;
  let discount = 0;
  let couponError = null;
  if (cart.couponCode) {
    const r = await sale.checkCoupon(cart.couponCode, { user, event, subtotal: afterGroup, transaction });
    if (r.ok) ({ coupon, discount } = r);
    else couponError = r.message;
  }

  // Sadakat puanı (en fazla kalan tutarın yarısı)
  const fresh = await User.findByPk(user.id, { attributes: ["points"], transaction });
  const availablePoints = fresh ? fresh.points : 0;
  const maxPoints = Math.floor((afterGroup - discount) * sale.POINTS_MAX_RATIO);
  const pointsUsed = cart.usePoints ? Math.min(availablePoints, maxPoints) : 0;

  const total = afterGroup - discount - pointsUsed;
  return {
    event, lines, subtotal, groupDiscount, discount, coupon, couponError,
    availablePoints, maxPoints, pointsUsed, usePoints: Boolean(cart.usePoints),
    total, pointsToEarn: Math.floor(total / sale.POINT_EVERY_TL),
    count, limit, already,
  };
}

// Formdan sepet kalemlerini oku: qty[t12]=2 ve koltuklu türler için seats[t12][]=C5
function readItems(body) {
  const items = [];
  const seatInput = body.seats && typeof body.seats === "object" && !Array.isArray(body.seats) ? body.seats : {};
  for (const [key, val] of Object.entries(seatInput)) {
    if (!/^t\d+$/.test(key)) continue;
    const list = [].concat(val).map((s) => String(s).toUpperCase().slice(0, 4)).slice(0, 20);
    if (list.length) items.push({ ticketTypeId: parseInt(key.slice(1), 10), qty: list.length, seats: list });
  }
  // "t" öneki sayısal anahtarların diziye dönüşmesini önler
  const qtyInput = body.qty && typeof body.qty === "object" && !Array.isArray(body.qty) ? body.qty : {};
  for (const [key, q] of Object.entries(qtyInput)) {
    if (!/^t\d+$/.test(key)) continue;
    const id = parseInt(key.slice(1), 10);
    const qty = parseInt(q, 10);
    if (qty > 0 && !items.some((i) => i.ticketTypeId === id)) items.push({ ticketTypeId: id, qty });
  }
  return items;
}

// Etkinlik sayfasındaki bilet seçimi veya koltuk seçimi -> sepet
exports.addToCart = async (req, res) => {
  const event = await Event.findByPk(parseInt(req.body.eventId, 10));
  if (!event) {
    req.flash("danger", "Etkinlik bulunamadı.");
    return res.redirect("/etkinlikler");
  }
  const items = readItems(req.body);
  if (!items.length) {
    req.flash("warning", "Lütfen en az bir bilet seçin.");
    return res.redirect(`/etkinlik/${event.slug}`);
  }
  const cart = { eventId: event.id, items, couponCode: null, usePoints: false };
  const summary = await buildCart(req.user, cart);
  if (summary.error) {
    req.flash("danger", summary.error);
    return res.redirect(`/etkinlik/${event.slug}`);
  }
  req.session.cart = cart;
  res.redirect("/odeme");
};

// Koltuk seçim sayfası
exports.seatPicker = async (req, res, next) => {
  const event = await Event.findOne({ where: { slug: req.params.slug, published: true }, include: [Category] });
  if (!event) return next();
  const tt = await TicketType.findOne({ where: { id: parseInt(req.params.typeId, 10), eventId: event.id } });
  if (!tt || !seats.isSeated(tt)) return next();
  const block = sale.purchaseBlock(event, req.user);
  if (block) {
    req.flash("warning", block.message);
    return res.redirect(`/etkinlik/${event.slug}`);
  }
  if (tt.vipOnly && req.user.role !== "vip") {
    req.flash("warning", `"${tt.name}" yalnızca VIP üyelere özeldir.`);
    return res.redirect(`/etkinlik/${event.slug}`);
  }
  const [taken, already, available] = await Promise.all([
    Ticket.findAll({ where: { ticketTypeId: tt.id, status: "valid", seatLabel: { [Op.ne]: null } }, attributes: ["seatLabel"], raw: true }),
    sale.userTicketsForEvent(req.user.id, event.id),
    waitlist.availableFor(tt, req.user.id),
  ]);
  const limit = sale.PER_EVENT_LIMIT[req.user.role] || 0;
  const max = Math.min(limit - already, available);
  res.render("site/seats", {
    title: `Koltuk seçimi · ${event.title}`,
    event, tt, rows: seats.layout(tt), taken: new Set(taken.map((t) => t.seatLabel)), max, limit, already,
  });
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
  res.render("site/checkout", { title: "Ödeme", s: summary, GROUP_MIN: sale.GROUP_MIN, GROUP_RATE: sale.GROUP_RATE, POINT_EVERY_TL: sale.POINT_EVERY_TL });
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

// Sadakat puanı kullanımını aç/kapat
exports.togglePoints = (req, res) => {
  const cart = req.session.cart;
  if (!cart) return res.redirect("/etkinlikler");
  cart.usePoints = !cart.usePoints;
  req.flash("info", cart.usePoints ? "Sadakat puanlarınız ödemeye uygulandı." : "Puan kullanımı kaldırıldı.");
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
  let becameVip = false;
  try {
    summary = await buildCart(req.user, cart, { transaction: t });
    if (summary.error) throw new PurchaseError(summary.error);
    if (summary.couponError) throw new PurchaseError(summary.couponError, "coupon");

    // Kontenjanı güvenli şekilde düş: yalnızca (başkalarına ayrılanlar hariç) yeterli yer varsa güncellenir
    for (const line of summary.lines) {
      let maxSold = line.ticketType.capacity - line.qty - Math.max(0, line.heldOthers);
      // Erken kuşak fiyatından bilet alınıyorsa, o biletler bu arada başkasına satılmamış olmalı
      if (line.earlyCount) maxSold = Math.min(maxSold, line.ticketType.earlyQuota - line.earlyCount);
      const [affected] = await TicketType.update(
        { sold: sequelize.literal(`sold + ${line.qty}`) },
        { where: { id: line.ticketType.id, sold: { [Op.lte]: maxSold } }, transaction: t },
      );
      if (!affected) {
        throw new PurchaseError(line.earlyCount
          ? `"${line.ticketType.name}" erken kuşak biletleri az önce tükendi; fiyat güncellendi, lütfen sepetinizi kontrol edin.`
          : `"${line.ticketType.name}" için yeterli bilet kalmadı.`);
      }
    }

    if (summary.coupon) {
      const where = { id: summary.coupon.id };
      if (summary.coupon.usageLimit !== null) where.usedCount = { [Op.lt]: summary.coupon.usageLimit };
      const [affected] = await Coupon.update({ usedCount: sequelize.literal("usedCount + 1") }, { where, transaction: t });
      if (!affected) throw new PurchaseError("Kuponun kullanım limiti az önce doldu.", "coupon");
    }

    if (summary.pointsUsed) {
      const [affected] = await User.update(
        { points: sequelize.literal(`points - ${summary.pointsUsed}`) },
        { where: { id: req.user.id, points: { [Op.gte]: summary.pointsUsed } }, transaction: t },
      );
      if (!affected) throw new PurchaseError("Puan bakiyeniz değişti, lütfen tekrar deneyin.", "points");
    }

    const order = await Order.create({
      code: sale.makeCode(8, "BH-"),
      userId: req.user.id,
      eventId: summary.event.id,
      subtotal: summary.subtotal,
      groupDiscount: summary.groupDiscount,
      discount: summary.discount,
      pointsUsed: summary.pointsUsed,
      pointsEarned: summary.pointsToEarn,
      total: summary.total,
      couponId: summary.coupon ? summary.coupon.id : null,
      couponCode: summary.coupon ? summary.coupon.code : null,
      status: "paid",
    }, { transaction: t });

    const tickets = [];
    for (const line of summary.lines) {
      for (let i = 0; i < line.qty; i++) {
        tickets.push({
          code: sale.makeCode(12), orderId: order.id, ticketTypeId: line.ticketType.id, price: line.prices[i],
          seatLabel: line.seats ? line.seats[i] : null,
        });
      }
      await waitlist.markDone(req.user.id, line.ticketType.id, t);
    }
    await Ticket.bulkCreate(tickets, { transaction: t });

    // Kazanılan puanlar ve otomatik VIP
    if (summary.pointsToEarn) {
      await User.update({ points: sequelize.literal(`points + ${summary.pointsToEarn}`) }, { where: { id: req.user.id }, transaction: t });
    }
    if (req.user.role === "user") {
      const spent = await Order.sum("total", { where: { userId: req.user.id, status: "paid" }, transaction: t });
      if (spent >= sale.AUTO_VIP_SPEND) {
        await User.update({ role: "vip", vipSince: new Date() }, { where: { id: req.user.id }, transaction: t });
        becameVip = true;
      }
    }
    await notify(req.user.id, {
      type: "order",
      title: `Siparişiniz onaylandı: ${summary.event.title}`,
      body: `${summary.count} bilet · ${money(summary.total)}${summary.pointsToEarn ? ` · +${summary.pointsToEarn} puan kazandınız` : ""}`,
      link: `/biletlerim/${order.code}`,
    }, t);
    if (becameVip) {
      await notify(req.user.id, {
        type: "vip",
        title: "Tebrikler, artık VIP üyesiniz!",
        body: `Toplam harcamanız ${money(sale.AUTO_VIP_SPEND)} tutarını geçti. VIP alanlar, ön satışlar ve VIP kuponlar sizi bekliyor.`,
        link: "/vip",
      }, t);
    }
    await t.commit();

    delete req.session.cart;
    req.flash("success", `Ödeme başarılı! Biletleriniz hazır.${summary.pointsToEarn ? ` ${summary.pointsToEarn} sadakat puanı kazandınız.` : ""}`);
    if (becameVip) req.flash("success", "Tebrikler! Toplam harcamanızla otomatik olarak VIP üye oldunuz.");
    res.redirect(`/biletlerim/${order.code}`);
  } catch (err) {
    await t.rollback();
    if (!(err instanceof PurchaseError)) throw err;
    req.flash("danger", err.message);
    if (err.kind === "coupon") {
      cart.couponCode = null;
      return res.redirect("/odeme");
    }
    if (err.kind === "points") {
      cart.usePoints = false;
      return res.redirect("/odeme");
    }
    delete req.session.cart;
    res.redirect(summary && summary.event ? `/etkinlik/${summary.event.slug}` : "/etkinlikler");
  }
};

// ======================= BİLETLERİM =======================
exports.myOrders = async (req, res) => {
  const [orders, gifted] = await Promise.all([
    Order.findAll({
      where: { userId: req.user.id },
      include: [{ model: Event, include: [Category] }, { model: Ticket, include: [TicketType] }],
      order: [["createdAt", "DESC"]],
    }),
    Ticket.findAll({
      where: { holderId: req.user.id },
      include: [TicketType, { model: Order, include: [{ model: Event, include: [Category] }, { model: User, attributes: ["name"] }] }],
      order: [["giftedAt", "DESC"]],
    }),
  ]);
  res.render("site/orders", { title: "Biletlerim", orders, gifted, canCancel });
};

function canCancel(order) {
  if (order.status !== "paid") return false;
  if ((order.Tickets || []).some((t) => t.checkedInAt || t.holderId)) return false; // kullanılmış veya hediye edilmiş bilet varsa iptal yok
  return new Date(order.Event.startsAt) - Date.now() > sale.CANCEL_HOURS * 3600 * 1000;
}

const qrFor = (order, ticket) => QRCode.toDataURL(`BILETHANE:${order.code}:${ticket.code}`, { margin: 1, width: 220 });

// Hediye edilebilir mi? (sahibinde, geçerli, kullanılmamış, etkinlik ileride)
function giftable(order, ticket) {
  return order.status === "paid" && ticket.status === "valid" && !ticket.holderId && !ticket.checkedInAt && new Date(order.Event.startsAt) > new Date();
}

exports.orderDetail = async (req, res, next) => {
  const order = await Order.findOne({
    where: { code: req.params.code },
    include: [{ model: Event, include: [Category] }, { model: Ticket, include: [TicketType, { model: User, as: "Holder", attributes: ["name", "email"] }] }],
    order: [[Ticket, "id", "ASC"]],
  });
  if (!order || (order.userId !== req.user.id && req.user.role !== "admin")) return next();
  const qrs = {};
  for (const ticket of order.Tickets) {
    if (!ticket.holderId) qrs[ticket.code] = await qrFor(order, ticket); // hediye edilen biletin QR'ı artık alıcıda
  }
  res.render("site/order-detail", {
    title: `Sipariş ${order.code}`, order, qrs, giftable, cancellable: canCancel(order), CANCEL_HOURS: sale.CANCEL_HOURS,
  });
};

// Sipariş biletlerini PDF olarak indir (hediye edilenler hariç)
exports.orderPdf = async (req, res, next) => {
  const order = await Order.findOne({
    where: { code: req.params.code },
    include: [Event, { model: Ticket, include: [TicketType] }, { model: User, attributes: ["name"] }],
    order: [[Ticket, "id", "ASC"]],
  });
  if (!order || (order.userId !== req.user.id && req.user.role !== "admin")) return next();
  const tickets = order.Tickets.filter((t) => t.status === "valid" && !t.holderId);
  if (!tickets.length) {
    req.flash("warning", "Bu siparişte indirilebilecek geçerli bilet yok.");
    return res.redirect(`/biletlerim/${order.code}`);
  }
  tickets.forEach((t) => { t.holderName = order.User.name; });
  await ticketsPdf(res, { order, tickets, filename: `bilethane-${order.code}.pdf` });
};

// Tek bilet sayfası (hediye alan kişi için QR kod ve PDF)
exports.ticketDetail = async (req, res, next) => {
  const ticket = await Ticket.findOne({
    where: { code: String(req.params.code).toUpperCase() },
    include: [TicketType, { model: User, as: "Holder", attributes: ["id", "name"] }, { model: Order, include: [{ model: Event, include: [Category] }, { model: User, attributes: ["id", "name"] }] }],
  });
  if (!ticket) return next();
  const ownerId = ticket.Order.userId;
  const isHolder = ticket.holderId ? ticket.holderId === req.user.id : ownerId === req.user.id;
  if (!isHolder && ownerId !== req.user.id && req.user.role !== "admin") return next();
  if (req.query.pdf === "1" && (isHolder || req.user.role === "admin") && ticket.status === "valid") {
    ticket.holderName = ticket.Holder ? ticket.Holder.name : ticket.Order.User.name;
    return ticketsPdf(res, { order: ticket.Order, tickets: [ticket], filename: `bilethane-${ticket.code}.pdf` });
  }
  const qr = isHolder || req.user.role === "admin" ? await qrFor(ticket.Order, ticket) : null;
  res.render("site/ticket", { title: `Bilet ${ticket.code}`, ticket, qr, isHolder });
};

// Bileti başka bir üyeye hediye et (e-posta adresiyle)
exports.giftTicket = async (req, res, next) => {
  const ticket = await Ticket.findOne({ where: { code: String(req.params.code).toUpperCase() }, include: [TicketType, { model: Order, include: [Event] }] });
  if (!ticket || ticket.Order.userId !== req.user.id) return next();
  const back = `/biletlerim/${ticket.Order.code}`;
  if (!giftable(ticket.Order, ticket)) {
    req.flash("danger", "Bu bilet hediye edilemez (kullanılmış, iptal edilmiş, zaten hediye edilmiş veya etkinlik geçmiş olabilir).");
    return res.redirect(back);
  }
  const email = String(req.body.email || "").trim().toLowerCase();
  const recipient = await User.findOne({ where: { email } });
  if (!recipient || !["user", "vip"].includes(recipient.role)) {
    req.flash("danger", "Bu e-posta adresiyle kayıtlı bir üye bulunamadı. Hediye edebilmeniz için alıcının BiletHane üyesi olması gerekir.");
    return res.redirect(back);
  }
  if (recipient.id === req.user.id) {
    req.flash("warning", "Bileti kendinize hediye edemezsiniz.");
    return res.redirect(back);
  }
  if (ticket.TicketType.vipOnly && recipient.role !== "vip") {
    req.flash("danger", "VIP biletler yalnızca VIP üyelere hediye edilebilir.");
    return res.redirect(back);
  }
  await ticket.update({ holderId: recipient.id, giftedAt: new Date() });
  await notify(recipient.id, {
    type: "gift",
    title: `${req.user.name} size bilet hediye etti!`,
    body: `${ticket.Order.Event.title} · ${ticket.TicketType.name}${ticket.seatLabel ? ` · Koltuk ${ticket.seatLabel}` : ""}`,
    link: `/bilet/${ticket.code}`,
  });
  req.flash("success", `Bilet ${recipient.name} adlı üyeye hediye edildi. QR kod artık onun hesabında.`);
  res.redirect(back);
};

exports.cancelOrder = async (req, res, next) => {
  const order = await Order.findOne({ where: { code: req.params.code, userId: req.user.id }, include: [Event, Ticket] });
  if (!order) return next();
  if (!canCancel(order)) {
    req.flash("danger", `Bu sipariş iptal edilemez. Etkinliğe ${sale.CANCEL_HOURS} saatten az kalan, kullanılmış/hediye edilmiş bilet içeren veya zaten iptal edilmiş siparişler iptal edilemez.`);
    return res.redirect(`/biletlerim/${order.code}`);
  }
  const perType = {};
  for (const ticket of order.Tickets) {
    if (ticket.status === "valid") perType[ticket.ticketTypeId] = (perType[ticket.ticketTypeId] || 0) + 1;
  }
  await sequelize.transaction(async (t) => {
    for (const [typeId, n] of Object.entries(perType)) {
      await TicketType.update({ sold: sequelize.literal(`sold - ${n}`) }, { where: { id: typeId }, transaction: t });
    }
    await Ticket.update({ status: "cancelled" }, { where: { orderId: order.id }, transaction: t });
    await order.update({ status: "cancelled" }, { transaction: t });
    if (order.couponId) {
      await Coupon.update({ usedCount: sequelize.literal("usedCount - 1") }, { where: { id: order.couponId, usedCount: { [Op.gt]: 0 } }, transaction: t });
    }
    // Harcanan puan iade edilir, kazanılan puan geri alınır (bakiye sıfırın altına düşmez)
    if (order.pointsUsed || order.pointsEarned) {
      const user = await User.findByPk(order.userId, { transaction: t });
      await user.update({ points: Math.max(0, user.points + order.pointsUsed - order.pointsEarned) }, { transaction: t });
    }
  });
  // Boşalan yerleri bekleme listesindekilere ayır
  for (const typeId of Object.keys(perType)) await waitlist.offerFreed(Number(typeId));
  req.flash("success", `Siparişiniz iptal edildi. ${money(order.total)} iade edildi (simülasyon).${order.pointsUsed ? ` ${order.pointsUsed} puanınız iade edildi.` : ""}`);
  res.redirect(`/biletlerim/${order.code}`);
};

// ======================= BEKLEME LİSTESİ =======================
exports.joinWaitlist = async (req, res, next) => {
  const tt = await TicketType.findByPk(parseInt(req.params.typeId, 10), { include: [Event] });
  if (!tt) return next();
  const back = `/etkinlik/${tt.Event.slug}`;
  if (sale.eventPhase(tt.Event) === "past") {
    req.flash("warning", "Bu etkinlik sona erdi.");
    return res.redirect(back);
  }
  if (tt.vipOnly && req.user.role !== "vip") {
    req.flash("warning", `"${tt.name}" yalnızca VIP üyelere özeldir.`);
    return res.redirect(back);
  }
  if ((await waitlist.availableFor(tt, req.user.id)) > 0) {
    req.flash("info", "Bu bilet türünde yer var; doğrudan satın alabilirsiniz.");
    return res.redirect(back);
  }
  const existing = await WaitlistEntry.findOne({ where: { userId: req.user.id, ticketTypeId: tt.id, status: { [Op.in]: ["waiting", "offered"] } } });
  if (existing) {
    req.flash("info", "Zaten bu bilet türünün bekleme listesindesiniz.");
    return res.redirect(back);
  }
  await WaitlistEntry.create({ userId: req.user.id, ticketTypeId: tt.id });
  const position = await WaitlistEntry.count({ where: { ticketTypeId: tt.id, status: "waiting" } });
  req.flash("success", `"${tt.name}" bekleme listesine katıldınız (sıranız: ${position}). Yer açılınca size bildirim göndereceğiz.`);
  res.redirect(back);
};

exports.leaveWaitlist = async (req, res, next) => {
  const tt = await TicketType.findByPk(parseInt(req.params.typeId, 10), { include: [Event] });
  if (!tt) return next();
  const entry = await WaitlistEntry.findOne({ where: { userId: req.user.id, ticketTypeId: tt.id, status: { [Op.in]: ["waiting", "offered"] } } });
  if (entry) {
    const wasOffered = entry.status === "offered";
    await entry.update({ status: "cancelled" });
    if (wasOffered) await waitlist.offerFreed(tt.id); // ayrılan yer sıradakine geçer
    req.flash("info", "Bekleme listesinden çıktınız.");
  }
  res.redirect(`/etkinlik/${tt.Event.slug}`);
};
