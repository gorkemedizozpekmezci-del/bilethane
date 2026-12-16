// Yönetim paneli (yalnızca admin)
const { Op } = require("sequelize");
const {
  sequelize, User, Category, Event, TicketType, Coupon, Order, Ticket, News, GalleryImage, Question,
} = require("../model");
const { publicUrl, removeUpload, readImageUrl } = require("../middleware/upload");
const { onlineStats, onlineMembers, dayKey } = require("../middleware/counters");
const { Counter } = require("../model");
const { notify } = require("../helpers/notify");
const { roleLabel } = require("../helpers/format");
const waitlist = require("../helpers/waitlist");
const seats = require("../helpers/seats");

// ---- Yardımcılar ----
const text = (v, max = 255) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const int = (v) => {
  const n = parseInt(v, 10);
  return Number.isNaN(n) ? null : n;
};
const date = (v) => {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};
const bool = (v) => v === "on" || v === "1" || v === "true";

// ======================= DASHBOARD =======================
exports.dashboard = async (req, res) => {
  const now = new Date();
  const [revenue, ticketsSold, roleRows, pendingQuestions, visitors, recentOrders, paidOrders, upcoming] = await Promise.all([
    Order.sum("total", { where: { status: "paid" } }),
    Ticket.count({ where: { status: "valid" } }),
    User.findAll({ attributes: ["role", [sequelize.fn("COUNT", sequelize.col("id")), "count"]], group: ["role"], raw: true }),
    Question.count({ where: { answer: null } }),
    Counter.findByPk("visitors"),
    Order.findAll({ include: [{ model: User, attributes: ["name", "role"] }, { model: Event, attributes: ["title"] }], order: [["createdAt", "DESC"]], limit: 6 }),
    Order.findAll({ where: { status: "paid" }, include: [{ model: Event, attributes: ["categoryId"], include: [{ model: Category, attributes: ["name", "color"] }] }, { model: Ticket, attributes: ["id"] }] }),
    Event.findAll({ where: { startsAt: { [Op.gt]: now } }, include: [TicketType, Category], order: [["startsAt", "ASC"]] }),
  ]);

  const roles = { user: 0, vip: 0, editor: 0, admin: 0 };
  // Şu an çevrimiçi üyeler (son 5 dakika)
  const onlineList = onlineMembers();
  const onlineUsers = onlineList.length
    ? await User.findAll({ where: { id: onlineList.map((o) => o.userId) }, attributes: ["id", "name", "email", "role"] })
    : [];
  const onlineNow = onlineList.map((o) => ({ ...o, user: onlineUsers.find((u) => u.id === o.userId) })).filter((o) => o.user);
  roleRows.forEach((r) => { roles[r.role] = Number(r.count); });

  // Kategoriye göre ciro
  const byCategory = {};
  paidOrders.forEach((o) => {
    const c = o.Event.Category;
    if (!byCategory[c.name]) byCategory[c.name] = { total: 0, color: c.color };
    byCategory[c.name].total += o.total;
  });

  // Son 14 gün satılan bilet
  // Son 14 günün ziyaretçi sayıları: { "2026-12-10": 12, ... }
  const { VisitDay } = require("../model");
  const visitDays = Object.fromEntries((await VisitDay.findAll({ raw: true })).map((v) => [v.day, v.count]));

  const days = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - i);
    days.push({ date: d, label: d.toLocaleDateString("tr-TR", { day: "numeric", month: "short" }), tickets: 0 });
  }
  paidOrders.forEach((o) => {
    const created = new Date(o.createdAt);
    const day = days.find((d) => created >= d.date && created < new Date(d.date.getTime() + 86400000));
    if (day) day.tickets += o.Tickets.length;
  });

  res.render("admin/dashboard", {
    title: "Genel Bakış",
    menu: "dashboard",
    stats: { revenue: revenue || 0, ticketsSold, pendingQuestions, visitors: visitors ? visitors.value : 0, todayVisitors: visitDays[dayKey()] || 0, online: onlineStats() },
    roles,
    onlineNow,
    recentOrders,
    upcoming,
    chart: {
      categories: Object.keys(byCategory),
      categoryTotals: Object.values(byCategory).map((c) => c.total),
      categoryColors: Object.values(byCategory).map((c) => c.color),
      dayLabels: days.map((d) => d.label),
      dayTickets: days.map((d) => d.tickets),
      dayVisitors: days.map((d) => visitDays[dayKey(d.date)] || 0),
    },
  });
};

// ======================= ETKİNLİKLER =======================
exports.events = async (req, res) => {
  const events = await Event.findAll({ include: [Category, TicketType], order: [["startsAt", "DESC"]] });
  res.render("admin/events", { title: "Etkinlikler", menu: "events", events });
};

function readEventForm(body) {
  return {
    title: text(body.title, 150),
    categoryId: int(body.categoryId),
    summary: text(body.summary, 300),
    description: text(body.description, 10000),
    venue: text(body.venue, 120),
    city: text(body.city, 60),
    startsAt: date(body.startsAt),
    presaleStartsAt: date(body.presaleStartsAt),
    saleStartsAt: date(body.saleStartsAt),
    featured: bool(body.featured),
    published: bool(body.published),
  };
}

async function validateEvent(v) {
  const errors = [];
  if (v.title.length < 3) errors.push("Etkinlik adı en az 3 karakter olmalıdır.");
  if (!v.categoryId || !(await Category.findByPk(v.categoryId))) errors.push("Geçerli bir kategori seçin.");
  if (!v.venue) errors.push("Mekan zorunludur.");
  if (!v.city) errors.push("Şehir zorunludur.");
  if (!v.startsAt) errors.push("Etkinlik tarihi zorunludur.");
  if (!v.saleStartsAt) errors.push("Genel satış başlangıç tarihi zorunludur.");
  if (v.startsAt && v.saleStartsAt && v.saleStartsAt >= v.startsAt) errors.push("Genel satış, etkinlik tarihinden önce başlamalıdır.");
  if (v.presaleStartsAt && v.saleStartsAt && v.presaleStartsAt >= v.saleStartsAt) errors.push("VIP ön satış, genel satıştan önce başlamalıdır.");
  return errors;
}

async function renderEventForm(res, event, errors = [], status = 200) {
  const categories = await Category.findAll({ order: [["sortOrder", "ASC"]] });
  const ticketTypes = event.id ? await TicketType.findAll({ where: { eventId: event.id }, order: [["sortOrder", "ASC"], ["price", "ASC"]] }) : [];
  res.status(status).render("admin/event-form", {
    title: event.id ? "Etkinliği Düzenle" : "Yeni Etkinlik",
    menu: "events",
    event,
    categories,
    ticketTypes,
    errors,
  });
}

exports.newEvent = (req, res) => renderEventForm(res, { published: true });

exports.createEvent = async (req, res) => {
  const v = readEventForm(req.body);
  const link = readImageUrl(req.body.imageUrl); // dosya yerine görselin internetteki adresi
  const errors = await validateEvent(v);
  if (link.error) errors.push(link.error);
  if (errors.length) {
    if (req.file) removeUpload(publicUrl(req.file));
    return renderEventForm(res, { ...v, imageUrl: req.body.imageUrl }, errors, 422);
  }
  const event = await Event.create({ ...v, image: req.file ? publicUrl(req.file) : link.url });
  req.flash("success", "Etkinlik oluşturuldu. Şimdi bilet türlerini ekleyin.");
  res.redirect(`/admin/etkinlikler/${event.id}/duzenle#biletler`);
};

exports.editEvent = async (req, res, next) => {
  const event = await Event.findByPk(req.params.id);
  if (!event) return next();
  renderEventForm(res, event);
};

exports.updateEvent = async (req, res, next) => {
  const event = await Event.findByPk(req.params.id);
  if (!event) return next();
  const v = readEventForm(req.body);
  const link = readImageUrl(req.body.imageUrl);
  const errors = await validateEvent(v);
  if (link.error) errors.push(link.error);
  if (errors.length) {
    if (req.file) removeUpload(publicUrl(req.file));
    return renderEventForm(res, { ...v, id: event.id, slug: event.slug, image: event.image, imageUrl: req.body.imageUrl }, errors, 422);
  }
  if (req.file) {
    removeUpload(event.image);
    v.image = publicUrl(req.file);
  } else if (bool(req.body.removeImage)) {
    removeUpload(event.image);
    v.image = null;
  } else if (link.url && link.url !== event.image) {
    removeUpload(event.image); // eski yüklenmiş dosya varsa silinir
    v.image = link.url;
  }
  await event.update(v);
  req.flash("success", "Etkinlik güncellendi.");
  res.redirect(`/admin/etkinlikler/${event.id}/duzenle`);
};

exports.deleteEvent = async (req, res, next) => {
  const event = await Event.findByPk(req.params.id);
  if (!event) return next();
  const orders = await Order.count({ where: { eventId: event.id } });
  if (orders) {
    req.flash("danger", "Bu etkinliğin siparişleri olduğu için silinemez. Bunun yerine yayından kaldırabilirsiniz.");
    return res.redirect("/admin/etkinlikler");
  }
  removeUpload(event.image);
  await event.destroy();
  req.flash("success", "Etkinlik silindi.");
  res.redirect("/admin/etkinlikler");
};

// ---- Bilet türleri ----
// Koltuk düzeni (sıra x koltuk) girilirse kontenjan otomatik hesaplanır
function readTicketType(body) {
  const seatRows = int(body.seatRows) || null;
  const seatCols = int(body.seatCols) || null;
  const seated = Boolean(seatRows && seatCols);
  return {
    name: text(body.name, 80),
    description: text(body.description, 200),
    price: int(body.price),
    capacity: seated ? seatRows * seatCols : int(body.capacity),
    vipOnly: bool(body.vipOnly),
    sortOrder: int(body.sortOrder) || 0,
    seatRows: seated ? seatRows : null,
    seatCols: seated ? seatCols : null,
    earlyPrice: int(body.earlyPrice),
    earlyQuota: int(body.earlyQuota) || null,
  };
}

function validateTicketType(v, existing = null) {
  const sold = existing ? existing.sold : 0;
  const errors = [];
  if (!v.name) errors.push("Bilet türü adı zorunludur.");
  if (v.price === null || v.price < 0) errors.push("Fiyat 0 veya daha büyük olmalıdır.");
  if (!v.capacity || v.capacity < 1) errors.push("Kontenjan en az 1 olmalıdır.");
  if (v.capacity !== null && v.capacity < sold) errors.push(`Kontenjan, satılmış bilet sayısından (${sold}) az olamaz.`);
  if (v.seatRows && (v.seatRows > seats.MAX_ROWS || v.seatCols > seats.MAX_COLS)) {
    errors.push(`Koltuk düzeni en fazla ${seats.MAX_ROWS} sıra ve sırada ${seats.MAX_COLS} koltuk olabilir.`);
  }
  // Erken kuşak: ikisi birlikte girilir, fiyat normal fiyattan düşük, adet kontenjanı aşmaz
  if ((v.earlyPrice !== null) !== (v.earlyQuota !== null)) errors.push("Erken kuşak için hem fiyatı hem bilet sayısını girin (ya da ikisini de boş bırakın).");
  else if (v.earlyPrice !== null) {
    if (v.earlyPrice < 0 || v.earlyPrice >= v.price) errors.push("Erken kuşak fiyatı normal fiyattan düşük olmalıdır.");
    if (v.earlyQuota < 1 || (v.capacity && v.earlyQuota > v.capacity)) errors.push("Erken kuşak bilet sayısı 1 ile kontenjan arasında olmalıdır.");
  }
  if (existing && sold > 0 && (existing.seatRows !== v.seatRows || existing.seatCols !== v.seatCols)) {
    errors.push("Satış yapılmış bir bilet türünün koltuk düzeni değiştirilemez.");
  }
  return errors;
}

exports.createTicketType = async (req, res, next) => {
  const event = await Event.findByPk(req.params.id);
  if (!event) return next();
  const v = readTicketType(req.body);
  const errors = validateTicketType(v);
  if (errors.length) req.flash("danger", errors.join(" "));
  else {
    await TicketType.create({ ...v, eventId: event.id });
    req.flash("success", `"${v.name}" bilet türü eklendi.`);
  }
  res.redirect(`/admin/etkinlikler/${event.id}/duzenle#biletler`);
};

exports.updateTicketType = async (req, res, next) => {
  const tt = await TicketType.findByPk(req.params.id);
  if (!tt) return next();
  const v = readTicketType(req.body);
  const errors = validateTicketType(v, tt);
  if (errors.length) req.flash("danger", errors.join(" "));
  else {
    const grew = v.capacity > tt.capacity;
    await tt.update(v);
    // Kontenjan artırıldıysa bekleme listesindekilere yer ayır
    const offered = grew ? await waitlist.offerFreed(tt.id) : 0;
    req.flash("success", `"${v.name}" güncellendi.${offered ? ` Bekleme listesindeki ${offered} kişiye bilet ayrıldı.` : ""}`);
  }
  res.redirect(`/admin/etkinlikler/${tt.eventId}/duzenle#biletler`);
};

exports.deleteTicketType = async (req, res, next) => {
  const tt = await TicketType.findByPk(req.params.id);
  if (!tt) return next();
  const used = await Ticket.count({ where: { ticketTypeId: tt.id } });
  if (used) req.flash("danger", "Bu bilet türünden satış yapıldığı için silinemez.");
  else {
    await tt.destroy();
    req.flash("success", "Bilet türü silindi.");
  }
  res.redirect(`/admin/etkinlikler/${tt.eventId}/duzenle#biletler`);
};

// ======================= KATEGORİLER =======================
exports.categories = async (req, res) => {
  const categories = await Category.findAll({ include: [{ model: Event, attributes: ["id"] }], order: [["sortOrder", "ASC"]] });
  res.render("admin/categories", { title: "Kategoriler", menu: "categories", categories });
};

function readCategory(body) {
  const color = text(body.color, 20);
  return {
    name: text(body.name, 60),
    icon: text(body.icon, 40).replace(/[^a-z0-9-]/g, "") || "ticket-perforated",
    color: /^#[0-9a-fA-F]{6}$/.test(color) ? color : "#3f5c9a",
    sortOrder: int(body.sortOrder) || 0,
  };
}

exports.createCategory = async (req, res) => {
  const v = readCategory(req.body);
  if (v.name.length < 2) req.flash("danger", "Kategori adı en az 2 karakter olmalıdır.");
  else {
    await Category.create(v);
    req.flash("success", `"${v.name}" kategorisi eklendi.`);
  }
  res.redirect("/admin/kategoriler");
};

exports.updateCategory = async (req, res, next) => {
  const cat = await Category.findByPk(req.params.id);
  if (!cat) return next();
  const v = readCategory(req.body);
  if (v.name.length < 2) req.flash("danger", "Kategori adı en az 2 karakter olmalıdır.");
  else {
    await cat.update(v);
    req.flash("success", "Kategori güncellendi.");
  }
  res.redirect("/admin/kategoriler");
};

exports.deleteCategory = async (req, res, next) => {
  const cat = await Category.findByPk(req.params.id);
  if (!cat) return next();
  const [events, coupons] = await Promise.all([Event.count({ where: { categoryId: cat.id } }), Coupon.count({ where: { categoryId: cat.id } })]);
  if (events || coupons) req.flash("danger", "Bu kategoriye bağlı etkinlik veya kupon olduğu için silinemez.");
  else {
    await cat.destroy();
    req.flash("success", "Kategori silindi.");
  }
  res.redirect("/admin/kategoriler");
};

// ======================= KUPONLAR =======================
exports.coupons = async (req, res) => {
  const coupons = await Coupon.findAll({ include: [Category], order: [["createdAt", "DESC"]] });
  res.render("admin/coupons", { title: "Kuponlar", menu: "coupons", coupons });
};

function readCoupon(body) {
  return {
    code: text(body.code, 40).toUpperCase().replace(/[^A-Z0-9_-]/g, ""),
    description: text(body.description, 200),
    discountType: body.discountType === "fixed" ? "fixed" : "percent",
    value: int(body.value),
    vipOnly: bool(body.vipOnly),
    categoryId: int(body.categoryId) || null,
    minTotal: int(body.minTotal) || 0,
    usageLimit: int(body.usageLimit) || null,
    expiresAt: date(body.expiresAt),
    active: bool(body.active),
  };
}

async function validateCoupon(v, id) {
  const errors = [];
  if (v.code.length < 3) errors.push("Kupon kodu en az 3 karakter olmalıdır (harf, rakam, - ve _).");
  if (!v.value || v.value < 1) errors.push("İndirim değeri en az 1 olmalıdır.");
  if (v.discountType === "percent" && v.value > 100) errors.push("Yüzde indirim 100'den büyük olamaz.");
  const where = { code: v.code };
  if (id) where.id = { [Op.ne]: id };
  if (v.code && (await Coupon.findOne({ where }))) errors.push("Bu kupon kodu zaten var.");
  return errors;
}

async function renderCouponForm(res, coupon, errors = [], status = 200) {
  const categories = await Category.findAll({ order: [["sortOrder", "ASC"]] });
  res.status(status).render("admin/coupon-form", { title: coupon.id ? "Kuponu Düzenle" : "Yeni Kupon", menu: "coupons", coupon, categories, errors });
}

exports.newCoupon = (req, res) => renderCouponForm(res, { active: true, discountType: "percent" });

exports.createCoupon = async (req, res) => {
  const v = readCoupon(req.body);
  const errors = await validateCoupon(v);
  if (errors.length) return renderCouponForm(res, v, errors, 422);
  await Coupon.create(v);
  req.flash("success", `"${v.code}" kuponu oluşturuldu.`);
  res.redirect("/admin/kuponlar");
};

exports.editCoupon = async (req, res, next) => {
  const coupon = await Coupon.findByPk(req.params.id);
  if (!coupon) return next();
  renderCouponForm(res, coupon);
};

exports.updateCoupon = async (req, res, next) => {
  const coupon = await Coupon.findByPk(req.params.id);
  if (!coupon) return next();
  const v = readCoupon(req.body);
  const errors = await validateCoupon(v, coupon.id);
  if (errors.length) return renderCouponForm(res, { ...v, id: coupon.id, usedCount: coupon.usedCount }, errors, 422);
  await coupon.update(v);
  req.flash("success", "Kupon güncellendi.");
  res.redirect("/admin/kuponlar");
};

exports.deleteCoupon = async (req, res, next) => {
  const coupon = await Coupon.findByPk(req.params.id);
  if (!coupon) return next();
  if (coupon.usedCount > 0) {
    await coupon.update({ active: false });
    req.flash("warning", "Kupon kullanıldığı için silinmedi, pasif hale getirildi.");
  } else {
    await coupon.destroy();
    req.flash("success", "Kupon silindi.");
  }
  res.redirect("/admin/kuponlar");
};

// ======================= DUYURU / HABER =======================
exports.news = async (req, res) => {
  const news = await News.findAll({ include: [{ model: Event, attributes: ["title"] }], order: [["publishedAt", "DESC"]] });
  res.render("admin/news", { title: "Duyurular & Haberler", menu: "news", news });
};

function readNews(body) {
  return {
    title: text(body.title, 150),
    summary: text(body.summary, 300),
    body: text(body.body, 20000),
    eventId: int(body.eventId) || null,
    isAnnouncement: bool(body.isAnnouncement),
    publishedAt: date(body.publishedAt) || new Date(),
  };
}

async function renderNewsForm(res, item, errors = [], status = 200) {
  const events = await Event.findAll({ attributes: ["id", "title"], order: [["startsAt", "DESC"]] });
  res.status(status).render("admin/news-form", { title: item.id ? "Duyuruyu Düzenle" : "Yeni Duyuru / Haber", menu: "news", item, events, errors });
}

function validateNews(v) {
  const errors = [];
  if (v.title.length < 3) errors.push("Başlık en az 3 karakter olmalıdır.");
  if (v.body.length < 10) errors.push("İçerik en az 10 karakter olmalıdır.");
  return errors;
}

exports.newNews = (req, res) => renderNewsForm(res, { isAnnouncement: true, publishedAt: new Date() });

exports.createNews = async (req, res) => {
  const v = readNews(req.body);
  const link = readImageUrl(req.body.imageUrl);
  const errors = validateNews(v);
  if (link.error) errors.push(link.error);
  if (errors.length) {
    if (req.file) removeUpload(publicUrl(req.file));
    return renderNewsForm(res, { ...v, imageUrl: req.body.imageUrl }, errors, 422);
  }
  await News.create({ ...v, image: req.file ? publicUrl(req.file) : link.url });
  req.flash("success", "Duyuru yayınlandı.");
  res.redirect("/admin/haberler");
};

exports.editNews = async (req, res, next) => {
  const item = await News.findByPk(req.params.id);
  if (!item) return next();
  renderNewsForm(res, item);
};

exports.updateNews = async (req, res, next) => {
  const item = await News.findByPk(req.params.id);
  if (!item) return next();
  const v = readNews(req.body);
  const link = readImageUrl(req.body.imageUrl);
  const errors = validateNews(v);
  if (link.error) errors.push(link.error);
  if (errors.length) {
    if (req.file) removeUpload(publicUrl(req.file));
    return renderNewsForm(res, { ...v, id: item.id, image: item.image, imageUrl: req.body.imageUrl }, errors, 422);
  }
  if (req.file) {
    removeUpload(item.image);
    v.image = publicUrl(req.file);
  } else if (bool(req.body.removeImage)) {
    removeUpload(item.image);
    v.image = null;
  } else if (link.url && link.url !== item.image) {
    removeUpload(item.image);
    v.image = link.url;
  }
  await item.update(v);
  req.flash("success", "Duyuru güncellendi.");
  res.redirect("/admin/haberler");
};

exports.deleteNews = async (req, res, next) => {
  const item = await News.findByPk(req.params.id);
  if (!item) return next();
  removeUpload(item.image);
  await item.destroy();
  req.flash("success", "Duyuru silindi.");
  res.redirect("/admin/haberler");
};

// ======================= GALERİ =======================
exports.gallery = async (req, res) => {
  const [images, events] = await Promise.all([
    GalleryImage.findAll({ include: [{ model: Event, attributes: ["title"] }], order: [["createdAt", "DESC"]] }),
    Event.findAll({ attributes: ["id", "title"], order: [["startsAt", "DESC"]] }),
  ]);
  res.render("admin/gallery", { title: "Resim Galerisi", menu: "gallery", images, events });
};

// Çoklu yükleme: aynı anda en fazla 10 resim. Başlık verilmezse dosya adından üretilir.
// Galeriye ekleme: bilgisayardan dosya (en fazla 10) ve/veya her satıra bir görsel adresi (link)
exports.uploadImage = async (req, res) => {
  const files = req.files || [];
  const lines = String(req.body.imageUrls || "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean).slice(0, 20);
  const links = lines.map(readImageUrl);
  if (links.some((l) => l.error)) {
    files.forEach((f) => removeUpload(publicUrl(f)));
    req.flash("danger", links.find((l) => l.error).error);
    return res.redirect("/admin/galeri");
  }
  const sources = [
    ...files.map((f) => ({ src: publicUrl(f), name: f.originalname.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim().slice(0, 120) })),
    ...links.map((l) => ({ src: l.url, name: "Galeri görseli" })),
  ];
  if (!sources.length) {
    req.flash("danger", "Lütfen en az bir resim seçin veya bir görsel adresi girin.");
    return res.redirect("/admin/galeri");
  }
  const baseTitle = text(req.body.title, 110);
  const eventId = int(req.body.eventId) || null;
  await GalleryImage.bulkCreate(sources.map((s, i) => ({
    title: baseTitle ? (sources.length > 1 ? `${baseTitle} (${i + 1})` : baseTitle) : s.name,
    eventId,
    filename: s.src,
  })));
  req.flash("success", `${sources.length} resim galeriye eklendi.`);
  res.redirect("/admin/galeri");
};

// Yüklenmiş resmin başlığını ve bağlı olduğu etkinliği düzenle
exports.updateImage = async (req, res, next) => {
  const img = await GalleryImage.findByPk(req.params.id);
  if (!img) return next();
  await img.update({ title: text(req.body.title, 120), eventId: int(req.body.eventId) || null });
  req.flash("success", "Resim bilgileri güncellendi.");
  res.redirect("/admin/galeri");
};

exports.deleteImage = async (req, res, next) => {
  const img = await GalleryImage.findByPk(req.params.id);
  if (!img) return next();
  removeUpload(img.filename);
  await img.destroy();
  req.flash("success", "Resim silindi.");
  res.redirect("/admin/galeri");
};

// ======================= SORU-CEVAP =======================
exports.questions = async (req, res) => {
  const filter = req.query.durum === "tumu" ? "tumu" : "bekleyen";
  const where = filter === "bekleyen" ? { answer: null } : {};
  const questions = await Question.findAll({
    where,
    include: [{ model: User, attributes: ["name", "email", "role"] }, { model: Event, attributes: ["title", "slug"] }],
    order: [["createdAt", "DESC"]],
  });
  res.render("admin/questions", { title: "Soru-Cevap", menu: "questions", questions, filter });
};

exports.answerQuestion = async (req, res, next) => {
  const q = await Question.findByPk(req.params.id, { include: [{ model: Event, attributes: ["title", "slug"] }] });
  if (!q) return next();
  const answer = text(req.body.answer, 2000);
  if (answer.length < 2) req.flash("danger", "Cevap boş olamaz.");
  else {
    const firstAnswer = !q.answer;
    await q.update({ answer, answeredAt: new Date() });
    if (firstAnswer) {
      await notify(q.userId, {
        type: "answer",
        title: "Sorunuz cevaplandı",
        body: `${q.Event ? q.Event.title + ": " : ""}"${q.body.slice(0, 80)}${q.body.length > 80 ? "…" : ""}"`,
        link: q.Event ? `/etkinlik/${q.Event.slug}#sorular` : "/soru-cevap",
      });
    }
    req.flash("success", "Soru cevaplandı ve yayınlandı.");
  }
  res.redirect(req.get("Referrer") || "/admin/sorular");
};

exports.deleteQuestion = async (req, res, next) => {
  const q = await Question.findByPk(req.params.id);
  if (!q) return next();
  await q.destroy();
  req.flash("success", "Soru silindi.");
  res.redirect(req.get("Referrer") || "/admin/sorular");
};

// ======================= KULLANICILAR =======================
exports.users = async (req, res) => {
  const q = text(req.query.q, 100);
  const role = ["user", "vip", "editor", "admin"].includes(req.query.rol) ? req.query.rol : "";
  const status = req.query.durum === "engelli" ? "engelli" : "";
  const where = {};
  if (q) where[Op.or] = [{ name: { [Op.like]: `%${q}%` } }, { email: { [Op.like]: `%${q}%` } }];
  if (role) where.role = role;
  if (status) where.bannedAt = { [Op.ne]: null };
  const users = await User.findAll({
    where,
    attributes: { exclude: ["passwordHash"] },
    include: [{ model: Order, attributes: ["id", "total", "status"] }],
    order: [["createdAt", "DESC"]],
  });
  res.render("admin/users", { title: "Kullanıcılar", menu: "users", users, q, role, status });
};

exports.changeRole = async (req, res, next) => {
  const user = await User.findByPk(req.params.id);
  if (!user) return next();
  const role = req.body.role;
  if (!["user", "vip", "editor", "admin"].includes(role)) {
    req.flash("danger", "Geçersiz rol.");
  } else if (user.id === req.user.id) {
    req.flash("danger", "Kendi rolünüzü değiştiremezsiniz.");
  } else {
    await user.update({ role, vipSince: role === "vip" ? user.vipSince || new Date() : null });
    req.flash("success", `${user.name} artık "${roleLabel(role)}".`);
  }
  res.redirect(req.get("Referrer") || "/admin/kullanicilar");
};

// ======================= SİPARİŞLER =======================
exports.orders = async (req, res) => {
  const status = ["paid", "cancelled"].includes(req.query.durum) ? req.query.durum : "";
  const orders = await Order.findAll({
    where: status ? { status } : {},
    include: [{ model: User, attributes: ["name", "email", "role"] }, { model: Event, attributes: ["title", "slug"] }, { model: Ticket, attributes: ["id"] }],
    order: [["createdAt", "DESC"]],
    limit: 200,
  });
  res.render("admin/orders", { title: "Siparişler", menu: "orders", orders, status });
};

// ======================= KAPIDA BİLET KONTROLÜ =======================
// Bilet kodu veya QR kodunun içeriği ("BILETHANE:BH-XXXX:KOD") girilebilir.
function parseTicketCode(input) {
  let s = String(input || "").trim().toUpperCase();
  if (s.includes(":")) s = s.split(":").pop();
  return s.replace(/[^A-Z0-9]/g, "").slice(0, 20);
}

function findTicket(code) {
  return Ticket.findOne({
    where: { code },
    include: [
      TicketType,
      { model: User, as: "Holder", attributes: ["name", "role"] },
      { model: Order, include: [{ model: User, attributes: ["name", "email", "role"] }, { model: Event, include: [Category] }] },
    ],
  });
}

// valid: girişe uygun | used: daha önce kullanılmış | cancelled: iptal | notfound: kayıt yok
function ticketState(ticket) {
  if (!ticket) return "notfound";
  if (ticket.status === "cancelled" || ticket.Order.status === "cancelled") return "cancelled";
  if (ticket.checkedInAt) return "used";
  return "valid";
}

exports.ticketCheck = async (req, res) => {
  const input = text(req.query.kod, 100);
  const code = input ? parseTicketCode(input) : "";
  const ticket = code ? await findTicket(code) : null;
  const state = input ? ticketState(ticket) : null;

  let eventStats = null;
  if (ticket) {
    const byEvent = { model: Order, where: { eventId: ticket.Order.eventId, status: "paid" }, attributes: [] };
    const [total, checked] = await Promise.all([
      Ticket.count({ where: { status: "valid" }, include: [byEvent] }),
      Ticket.count({ where: { status: "valid", checkedInAt: { [Op.ne]: null } }, include: [byEvent] }),
    ]);
    eventStats = { total, checked };
  }

  const recent = await Ticket.findAll({
    where: { checkedInAt: { [Op.ne]: null } },
    include: [TicketType, { model: Order, attributes: ["code"], include: [{ model: User, attributes: ["name"] }, { model: Event, attributes: ["title"] }] }],
    order: [["checkedInAt", "DESC"]],
    limit: 10,
  });

  res.render("admin/ticket-check", { title: "Kapıda Bilet Kontrolü", menu: "checkin", input, code, ticket, state, eventStats, recent });
};

const STATE_MESSAGES = {
  used: "Bu bilet daha önce kullanılmış. Giriş yapılamaz.",
  cancelled: "Bu bilet iptal edilmiş. Giriş yapılamaz.",
  notfound: "Bu koda ait bilet bulunamadı.",
};

// Girişi onayla: bilet "kullanıldı" olarak işaretlenir (aynı bilet ikinci kez kullanılamaz)
exports.checkIn = async (req, res) => {
  const code = parseTicketCode(req.params.code);
  const ticket = await findTicket(code);
  const state = ticketState(ticket);
  if (state === "valid") {
    const [n] = await Ticket.update({ checkedInAt: new Date() }, { where: { id: ticket.id, status: "valid", checkedInAt: null } });
    if (n) req.flash("success", `Giriş onaylandı: ${ticket.Order.User.name} · ${ticket.TicketType.name}`);
    else req.flash("danger", STATE_MESSAGES.used);
  } else {
    req.flash("danger", STATE_MESSAGES[state]);
  }
  res.redirect(`/admin/bilet-kontrol?kod=${encodeURIComponent(code)}`);
};

// Yanlışlıkla yapılan girişi geri al
exports.undoCheckIn = async (req, res) => {
  const code = parseTicketCode(req.params.code);
  const [n] = await Ticket.update({ checkedInAt: null }, { where: { code, checkedInAt: { [Op.ne]: null } } });
  req.flash(n ? "info" : "warning", n ? "Giriş geri alındı; bilet tekrar kullanılabilir." : "Bu bilet için geri alınacak bir giriş yok.");
  res.redirect(`/admin/bilet-kontrol?kod=${encodeURIComponent(code)}`);
};

// ======================= DEĞERLENDİRMELER (moderasyon) =======================
exports.reviews = async (req, res) => {
  const { Review } = require("../model");
  const reviews = await Review.findAll({
    include: [{ model: User, attributes: ["name", "email", "role"] }, { model: Event, attributes: ["title", "slug"] }],
    order: [["createdAt", "DESC"]],
  });
  res.render("admin/reviews", { title: "Değerlendirmeler", menu: "reviews", reviews });
};

// ======================= DIŞA AKTARMA (Excel uyumlu CSV) =======================
// Türkçe Excel'de doğrudan açılsın diye: UTF-8 BOM + noktalı virgül ayırıcı
function sendCsv(res, filename, header, rows) {
  const cell = (v) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [header, ...rows].map((r) => r.map(cell).join(";")).join("\r\n");
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.send("﻿" + csv);
}

const csvDate = (d) => (d ? new Date(d).toLocaleString("tr-TR") : "");

exports.ordersCsv = async (req, res) => {
  const status = ["paid", "cancelled"].includes(req.query.durum) ? req.query.durum : "";
  const orders = await Order.findAll({
    where: status ? { status } : {},
    include: [{ model: User, attributes: ["name", "email", "role"] }, { model: Event, attributes: ["title", "startsAt"] }, { model: Ticket, attributes: ["id", "seatLabel"] }],
    order: [["createdAt", "DESC"]],
  });
  sendCsv(res, `bilethane-siparisler-${new Date().toISOString().slice(0, 10)}.csv`,
    ["Sipariş", "Tarih", "Durum", "Üye", "E-posta", "Rol", "Etkinlik", "Etkinlik tarihi", "Bilet", "Koltuklar", "Ara toplam", "Grup indirimi", "Kupon", "Kupon indirimi", "Kullanılan puan", "Toplam", "Kazanılan puan"],
    orders.map((o) => [
      o.code, csvDate(o.createdAt), o.status === "paid" ? "Ödendi" : "İptal", o.User.name, o.User.email, o.User.role,
      o.Event.title, csvDate(o.Event.startsAt), o.Tickets.length, o.Tickets.map((t) => t.seatLabel).filter(Boolean).join(" "),
      o.subtotal, o.groupDiscount, o.couponCode || "", o.discount, o.pointsUsed, o.total, o.pointsEarned,
    ]));
};

exports.subscribers = async (req, res) => {
  const { Subscriber } = require("../model");
  const subscribers = await Subscriber.findAll({ order: [["createdAt", "DESC"]] });
  res.render("admin/subscribers", { title: "Bülten Aboneleri", menu: "subscribers", subscribers });
};

exports.subscribersCsv = async (req, res) => {
  const { Subscriber } = require("../model");
  const subscribers = await Subscriber.findAll({ order: [["createdAt", "DESC"]] });
  sendCsv(res, "bilethane-bulten-aboneleri.csv", ["E-posta", "Abonelik tarihi"], subscribers.map((s) => [s.email, csvDate(s.createdAt)]));
};

exports.deleteSubscriber = async (req, res, next) => {
  const { Subscriber } = require("../model");
  const s = await Subscriber.findByPk(req.params.id);
  if (!s) return next();
  await s.destroy();
  req.flash("success", `${s.email} bültenden çıkarıldı.`);
  res.redirect("/admin/bulten");
};

// ======================= KULLANICI ENGELLEME =======================
// Engellenen kullanıcı hemen oturumdan düşer ve tekrar giriş yapamaz. Yöneticiler ve kişi kendisi engellenemez.
exports.banUser = async (req, res, next) => {
  const user = await User.findByPk(req.params.id);
  if (!user) return next();
  if (user.id === req.user.id) req.flash("danger", "Kendinizi engelleyemezsiniz.");
  else if (user.role === "admin") req.flash("danger", "Yönetici hesapları engellenemez. Önce rolünü değiştirin.");
  else {
    await user.update({ bannedAt: new Date(), banReason: text(req.body.reason, 200) || null });
    req.flash("success", `${user.name} engellendi. Artık giriş yapamaz.`);
  }
  res.redirect(req.get("Referrer") || "/admin/kullanicilar");
};

exports.unbanUser = async (req, res, next) => {
  const user = await User.findByPk(req.params.id);
  if (!user) return next();
  await user.update({ bannedAt: null, banReason: null });
  req.flash("success", `${user.name} kullanıcısının engeli kaldırıldı.`);
  res.redirect(req.get("Referrer") || "/admin/kullanicilar");
};

// ======================= GİDEN E-POSTALAR (simülasyon) =======================
exports.outbox = async (req, res) => {
  const { EmailOutbox } = require("../model");
  const emails = await EmailOutbox.findAll({ order: [["createdAt", "DESC"]], limit: 100 });
  res.render("admin/outbox", { title: "Giden E-postalar", menu: "outbox", emails });
};
