// Ziyaretçilere açık sayfalar: ana sayfa, etkinlikler, haberler, galeri, soru-cevap, site haritası, VIP
const { Op } = require("sequelize");
const {
  Event, Category, TicketType, News, GalleryImage, Question, User, Ticket,
} = require("../model");
const sale = require("../helpers/sale");

const upcoming = () => ({ published: true, startsAt: { [Op.gt]: new Date() } });
const str = (v, max = 100) => (typeof v === "string" ? v.trim().slice(0, max) : "");

exports.home = async (req, res) => {
  const [featured, upcomingEvents, news, categories, eventCount, cityRows, tickets] = await Promise.all([
    Event.findAll({ where: { ...upcoming(), featured: true }, include: [Category, TicketType], order: [["startsAt", "ASC"]], limit: 3 }),
    Event.findAll({ where: upcoming(), include: [Category, TicketType], order: [["startsAt", "ASC"]], limit: 8 }),
    News.findAll({ order: [["publishedAt", "DESC"]], limit: 3 }),
    Category.findAll({
      order: [["sortOrder", "ASC"]],
      include: [{ model: Event, attributes: ["id"], where: upcoming(), required: false }],
    }),
    Event.count({ where: upcoming() }),
    Event.findAll({ attributes: ["city"], where: upcoming(), group: ["city"] }),
    Ticket.count({ where: { status: "valid" } }),
  ]);
  const stats = { events: eventCount, cities: cityRows.length, tickets };
  res.render("site/home", { title: "Ana Sayfa", featured, upcomingEvents, news, categories, stats });
};

// Tarih filtresi seçenekleri (etkinlikler sayfasındaki "Tarih" listesi)
const DATE_PRESETS = {
  bugun: "Bugün",
  yarin: "Yarın",
  haftasonu: "Bu hafta sonu",
  hafta: "Önümüzdeki 7 gün",
  ay: "Önümüzdeki 30 gün",
};

// "2026-12-20" -> yerel saatle o günün başlangıcı (geçersizse null)
function parseDay(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || "");
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

const addDays = (d, n) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};

// Seçilen tarih filtresini { from, to } aralığına çevirir. to hariçtir.
function dateRange(preset, fromStr, toStr) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  switch (preset) {
    case "bugun": return { from: today, to: addDays(today, 1) };
    case "yarin": return { from: addDays(today, 1), to: addDays(today, 2) };
    case "haftasonu": {
      const day = today.getDay(); // 0 = Pazar, 6 = Cumartesi
      const saturday = day === 0 ? addDays(today, -1) : addDays(today, (6 - day) % 7);
      return { from: saturday, to: addDays(saturday, 2) };
    }
    case "hafta": return { from: today, to: addDays(today, 7) };
    case "ay": return { from: today, to: addDays(today, 30) };
    default: {
      const from = parseDay(fromStr);
      const toDay = parseDay(toStr);
      return { from, to: toDay ? addDays(toDay, 1) : null };
    }
  }
}

// /etkinlikler ve /kategori/:slug
// Filtreler: q (arama), kategori, sehir, tarih (hazır aralık) veya baslangic/bitis (özel aralık)
exports.events = async (req, res, next) => {
  const q = str(req.query.q);
  const city = str(req.query.sehir, 60);
  const categorySlug = req.params.slug || str(req.query.kategori, 80);
  const preset = DATE_PRESETS[req.query.tarih] ? req.query.tarih : "";
  const fromStr = preset ? "" : str(req.query.baslangic, 10);
  const toStr = preset ? "" : str(req.query.bitis, 10);

  const where = upcoming();
  if (q) where.title = { [Op.like]: `%${q}%` };
  if (city) where.city = city;

  // Tarih aralığı: geçmiş etkinlikler zaten hariç, alt sınır "şimdi"den önce olamaz
  const range = dateRange(preset, fromStr, toStr);
  const now = new Date();
  if (range.from && range.from > now) where.startsAt = { [Op.gte]: range.from };
  if (range.to) where.startsAt = { ...where.startsAt, [Op.lt]: range.to };

  let category = null;
  if (categorySlug) {
    category = await Category.findOne({ where: { slug: categorySlug } });
    if (!category) return next();
    where.categoryId = category.id;
  }

  const [events, cityRows] = await Promise.all([
    Event.findAll({ where, include: [Category, TicketType], order: [["startsAt", "ASC"]] }),
    Event.findAll({ attributes: ["city"], where: upcoming(), group: ["city"], order: [["city", "ASC"]] }),
  ]);
  res.render("site/events", {
    title: category ? category.name : "Tüm Etkinlikler",
    events, category, q, city, cities: cityRows.map((r) => r.city),
    datePresets: DATE_PRESETS, preset, fromStr, toStr,
    filtered: Boolean(q || city || category || preset || fromStr || toStr),
  });
};

exports.eventDetail = async (req, res, next) => {
  const event = await Event.findOne({
    where: { slug: req.params.slug, published: true },
    include: [Category, TicketType],
    order: [[TicketType, "sortOrder", "ASC"], [TicketType, "price", "ASC"]],
  });
  if (!event) return next();

  // Cevaplanmış sorular + kullanıcının kendi bekleyen soruları
  const qWhere = { eventId: event.id, answer: { [Op.ne]: null } };
  const questionWhere = req.user ? { eventId: event.id, [Op.or]: [{ answer: { [Op.ne]: null } }, { userId: req.user.id }] } : qWhere;

  const [questions, gallery, news, userTicketCount] = await Promise.all([
    Question.findAll({ where: questionWhere, include: [{ model: User, attributes: ["name"] }], order: [["createdAt", "DESC"]] }),
    GalleryImage.findAll({ where: { eventId: event.id }, order: [["createdAt", "DESC"]], limit: 8 }),
    News.findAll({ where: { eventId: event.id }, order: [["publishedAt", "DESC"]], limit: 3 }),
    req.user ? sale.userTicketsForEvent(req.user.id, event.id) : 0,
  ]);

  const limit = req.user ? sale.PER_EVENT_LIMIT[req.user.role] || 0 : 0;
  res.render("site/event", {
    title: event.title,
    event,
    questions,
    gallery,
    news,
    phase: sale.eventPhase(event),
    block: sale.purchaseBlock(event, req.user),
    limit,
    userTicketCount,
    remainingLimit: Math.max(0, limit - userTicketCount),
    hasVipTickets: event.TicketTypes.some((t) => t.vipOnly),
  });
};

exports.newsList = async (req, res) => {
  const news = await News.findAll({ include: [{ model: Event, attributes: ["title", "slug"] }], order: [["publishedAt", "DESC"]] });
  res.render("site/news-list", { title: "Duyurular & Haberler", news });
};

exports.newsDetail = async (req, res, next) => {
  const item = await News.findOne({ where: { slug: req.params.slug }, include: [{ model: Event, include: [Category, TicketType] }] });
  if (!item) return next();
  const others = await News.findAll({ where: { id: { [Op.ne]: item.id } }, order: [["publishedAt", "DESC"]], limit: 4 });
  res.render("site/news-detail", { title: item.title, item, others });
};

exports.gallery = async (req, res) => {
  const eventId = parseInt(req.query.etkinlik, 10) || null;
  const where = eventId ? { eventId } : {};
  const [images, eventsWithImages] = await Promise.all([
    GalleryImage.findAll({ where, include: [{ model: Event, attributes: ["title", "slug"] }], order: [["createdAt", "DESC"]] }),
    Event.findAll({ attributes: ["id", "title"], include: [{ model: GalleryImage, attributes: ["id"], required: true }], order: [["startsAt", "DESC"]] }),
  ]);
  res.render("site/gallery", { title: "Galeri", images, eventsWithImages, eventId });
};

exports.qa = async (req, res) => {
  const [general, eventQuestions, myPending] = await Promise.all([
    Question.findAll({ where: { eventId: null, answer: { [Op.ne]: null } }, include: [{ model: User, attributes: ["name"] }], order: [["answeredAt", "DESC"]] }),
    Question.findAll({
      where: { eventId: { [Op.ne]: null }, answer: { [Op.ne]: null } },
      include: [{ model: User, attributes: ["name"] }, { model: Event, attributes: ["title", "slug"] }],
      order: [["answeredAt", "DESC"]],
      limit: 10,
    }),
    req.user ? Question.findAll({ where: { userId: req.user.id, answer: null }, include: [{ model: Event, attributes: ["title", "slug"] }], order: [["createdAt", "DESC"]] }) : [],
  ]);
  res.render("site/qa", { title: "Soru-Cevap", general, eventQuestions, myPending });
};

// Soru sor (genel veya etkinliğe özel). Yalnızca üyeler.
exports.askQuestion = async (req, res) => {
  const body = str(req.body.body, 1000);
  const eventId = parseInt(req.body.eventId, 10) || null;
  let back = "/soru-cevap";
  if (eventId) {
    const event = await Event.findByPk(eventId);
    if (!event) return res.redirect("/soru-cevap");
    back = `/etkinlik/${event.slug}#sorular`;
  }
  if (body.length < 10) {
    req.flash("warning", "Sorunuz en az 10 karakter olmalıdır.");
    return res.redirect(back);
  }
  await Question.create({ body, eventId, userId: req.user.id });
  req.flash("success", "Sorunuz alındı. Cevaplandığında burada yayınlanacak.");
  res.redirect(back);
};

exports.sitemap = async (req, res) => {
  const [categories, events, news] = await Promise.all([
    Category.findAll({ order: [["sortOrder", "ASC"]] }),
    Event.findAll({ where: upcoming(), include: [Category], order: [["startsAt", "ASC"]] }),
    News.findAll({ order: [["publishedAt", "DESC"]] }),
  ]);
  res.render("site/sitemap", { title: "Site Haritası", categories, events, news });
};

// Arama motorları için XML site haritası
exports.sitemapXml = async (req, res) => {
  const base = `${req.protocol}://${req.get("host")}`;
  const [categories, events, news] = await Promise.all([
    Category.findAll(),
    Event.findAll({ where: upcoming() }),
    News.findAll(),
  ]);
  const urls = [
    "/", "/etkinlikler", "/haberler", "/galeri", "/soru-cevap", "/vip", "/site-haritasi",
    ...categories.map((c) => `/kategori/${c.slug}`),
    ...events.map((e) => `/etkinlik/${e.slug}`),
    ...news.map((n) => `/haber/${n.slug}`),
  ];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
    .map((u) => `  <url><loc>${base}${u}</loc></url>`)
    .join("\n")}\n</urlset>\n`;
  res.type("application/xml").send(xml);
};

exports.vipPage = (req, res) => {
  res.render("site/vip", { title: "VIP Üyelik" });
};

// VIP üyelik satın alma (ödeme simülasyonu)
exports.buyVip = async (req, res) => {
  if (req.user.role === "vip") {
    req.flash("info", "Zaten VIP üyesiniz.");
    return res.redirect("/vip");
  }
  if (req.user.role !== "user") {
    req.flash("warning", "Bu hesap türü VIP üyelik alamaz.");
    return res.redirect("/vip");
  }
  await User.update({ role: "vip", vipSince: new Date() }, { where: { id: req.user.id } });
  req.flash("success", "Tebrikler, artık VIP üyesiniz! VIP alanlar, ön satışlar ve VIP kuponlar sizi bekliyor.");
  res.redirect("/vip");
};
