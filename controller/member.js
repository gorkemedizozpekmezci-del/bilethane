// Üyelere yönelik sosyal özellikler: favoriler, değerlendirmeler, bildirimler, satış alarmları, bülten
const { Op } = require("sequelize");
const {
  Event, Category, TicketType, Ticket, Order, Favorite, Review, Notification, SaleAlert, Subscriber, User,
} = require("../model");
const sale = require("../helpers/sale");
const { isStaff } = require("../helpers/format");

// Yalnızca site içi bir adrese geri dön (açık yönlendirme açığını önler)
function backTo(req, fallback) {
  const ref = req.get("Referrer");
  if (!ref) return fallback;
  try {
    const url = new URL(ref);
    if (url.host !== req.get("host")) return fallback;
    return url.pathname + url.search + url.hash;
  } catch {
    return fallback;
  }
}

// Kullanıcının bu etkinlik için kullanabileceği (kendisinde olan) geçerli bileti var mı?
async function hasTicketFor(userId, eventId) {
  const n = await Ticket.count({
    where: {
      status: "valid",
      [Op.or]: [{ holderId: userId }, { holderId: null, "$Order.userId$": userId }],
    },
    include: [{ model: Order, where: { eventId, status: "paid" }, attributes: [] }],
  });
  return n > 0;
}

// Etkinliklerin ortalama puanı ve yorum sayısı: { eventId: { avg, count } }
async function ratingsFor(eventIds) {
  if (!eventIds.length) return {};
  const reviews = await Review.findAll({ where: { eventId: eventIds }, attributes: ["eventId", "rating"], raw: true });
  const out = {};
  for (const r of reviews) {
    const o = out[r.eventId] || (out[r.eventId] = { sum: 0, count: 0 });
    o.sum += r.rating;
    o.count += 1;
  }
  for (const id of Object.keys(out)) out[id].avg = out[id].sum / out[id].count;
  return out;
}

// ======================= FAVORİLER =======================
exports.toggleFavorite = async (req, res) => {
  const event = await Event.findByPk(req.params.id);
  if (!event) {
    req.flash("danger", "Etkinlik bulunamadı.");
    return res.redirect("/etkinlikler");
  }
  const existing = await Favorite.findOne({ where: { userId: req.user.id, eventId: event.id } });
  if (existing) {
    await existing.destroy();
    req.flash("info", `"${event.title}" favorilerinizden çıkarıldı.`);
  } else {
    await Favorite.create({ userId: req.user.id, eventId: event.id });
    req.flash("success", `"${event.title}" favorilerinize eklendi.`);
  }
  res.redirect(backTo(req, `/etkinlik/${event.slug}`));
};

exports.favorites = async (req, res) => {
  const favs = await Favorite.findAll({
    where: { userId: req.user.id },
    include: [{ model: Event, where: { published: true }, include: [Category, TicketType] }],
    order: [[Event, "startsAt", "ASC"]],
  });
  const now = new Date();
  const events = favs.map((f) => f.Event);
  const ratings = await ratingsFor(events.filter((e) => e.startsAt <= now).map((e) => e.id));
  events.forEach((e) => {
    if (ratings[e.id]) { e.avgRating = ratings[e.id].avg; e.reviewCount = ratings[e.id].count; }
  });
  res.render("site/favorites", {
    title: "Favorilerim",
    upcoming: events.filter((e) => e.startsAt > now),
    past: events.filter((e) => e.startsAt <= now),
  });
};

// ======================= DEĞERLENDİRMELER =======================
exports.addReview = async (req, res, next) => {
  const event = await Event.findOne({ where: { slug: req.params.slug } });
  if (!event) return next();
  const back = `/etkinlik/${event.slug}#degerlendirmeler`;
  if (sale.eventPhase(event) !== "past") {
    req.flash("warning", "Etkinliği yalnızca gerçekleştikten sonra değerlendirebilirsiniz.");
    return res.redirect(back);
  }
  if (!(await hasTicketFor(req.user.id, event.id))) {
    req.flash("warning", "Yalnızca bu etkinliğe bileti olan üyeler değerlendirme yapabilir.");
    return res.redirect(back);
  }
  const rating = parseInt(req.body.rating, 10);
  const comment = String(req.body.comment || "").trim().slice(0, 1000);
  if (!(rating >= 1 && rating <= 5)) {
    req.flash("warning", "Lütfen 1 ile 5 arasında bir puan seçin.");
    return res.redirect(back);
  }
  const existing = await Review.findOne({ where: { userId: req.user.id, eventId: event.id } });
  if (existing) {
    await existing.update({ rating, comment });
    req.flash("success", "Değerlendirmeniz güncellendi.");
  } else {
    await Review.create({ userId: req.user.id, eventId: event.id, rating, comment });
    req.flash("success", "Değerlendirmeniz için teşekkürler!");
  }
  res.redirect(back);
};

exports.deleteReview = async (req, res, next) => {
  const review = await Review.findByPk(req.params.id, { include: [Event] });
  if (!review) return next();
  if (review.userId !== req.user.id && !isStaff(req.user)) {
    return res.status(403).render("error", { title: "Yetkisiz erişim", code: 403, message: "Bu değerlendirmeyi silemezsiniz." });
  }
  await review.destroy();
  req.flash("success", "Değerlendirme silindi.");
  res.redirect(backTo(req, `/etkinlik/${review.Event.slug}#degerlendirmeler`));
};

// ======================= BİLDİRİMLER =======================
exports.notifications = async (req, res) => {
  const items = await Notification.findAll({ where: { userId: req.user.id }, order: [["createdAt", "DESC"]], limit: 100 });
  res.render("site/notifications", { title: "Bildirimler", items });
};

// Bildirime tıklanınca okundu say ve bağlantısına git
exports.openNotification = async (req, res, next) => {
  const n = await Notification.findOne({ where: { id: req.params.id, userId: req.user.id } });
  if (!n) return next();
  if (!n.readAt) await n.update({ readAt: new Date() });
  const link = n.link && n.link.startsWith("/") && !n.link.startsWith("//") ? n.link : "/bildirimler";
  res.redirect(link);
};

exports.markAllRead = async (req, res) => {
  await Notification.update({ readAt: new Date() }, { where: { userId: req.user.id, readAt: null } });
  req.flash("info", "Tüm bildirimler okundu olarak işaretlendi.");
  res.redirect("/bildirimler");
};

// ======================= SATIŞ ALARMI =======================
exports.toggleSaleAlert = async (req, res, next) => {
  const event = await Event.findByPk(req.params.id);
  if (!event) return next();
  const existing = await SaleAlert.findOne({ where: { userId: req.user.id, eventId: event.id } });
  if (existing) {
    await existing.destroy();
    req.flash("info", "Satış alarmı kaldırıldı.");
  } else {
    if (!["soon", "presale"].includes(sale.eventPhase(event))) {
      req.flash("info", "Bu etkinliğin satışı zaten başladı.");
      return res.redirect(`/etkinlik/${event.slug}`);
    }
    await SaleAlert.create({ userId: req.user.id, eventId: event.id });
    req.flash("success", "Alarm kuruldu. Satış başladığında size bildirim göndereceğiz.");
  }
  res.redirect(backTo(req, `/etkinlik/${event.slug}`));
};

// ======================= BÜLTEN =======================
exports.subscribe = async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase().slice(0, 120);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    req.flash("warning", "Bülten için geçerli bir e-posta adresi girin.");
  } else if (await Subscriber.findOne({ where: { email } })) {
    req.flash("info", "Bu e-posta adresi zaten bültene kayıtlı.");
  } else {
    await Subscriber.create({ email });
    req.flash("success", "Bültenimize abone oldunuz. Yeni etkinliklerden ilk siz haberdar olacaksınız!");
  }
  res.redirect(backTo(req, "/"));
};

module.exports.hasTicketFor = hasTicketFor;
module.exports.ratingsFor = ratingsFor;
module.exports.backTo = backTo;
void User;
