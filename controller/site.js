// Ziyaretçilere açık sayfalar: ana sayfa, etkinlikler, haberler, galeri, soru-cevap, site haritası, VIP
const { Op } = require("sequelize");
const {
  Event, Category, TicketType, News, GalleryImage, Question, User, Ticket, Review, SaleAlert, WaitlistEntry,
} = require("../model");
const waitlist = require("../helpers/waitlist");
const seats = require("../helpers/seats");
const sale = require("../helpers/sale");
const reco = require("../helpers/recommend");
const { ratingsFor, hasTicketFor } = require("./member");

const upcoming = () => ({ published: true, startsAt: { [Op.gt]: new Date() } });
// Yayın tarihi gelmiş duyurular (ileri tarihli duyurular o güne kadar ziyaretçilere gösterilmez)
const publishedNews = () => ({ publishedAt: { [Op.lte]: new Date() } });
const NEWS_PER_PAGE = 9;
const { isStaff } = require("../helpers/format");
const { trackViewer } = require("../middleware/counters");
const str = (v, max = 100) => (typeof v === "string" ? v.trim().slice(0, max) : "");

exports.home = async (req, res) => {
  const [featured, upcomingEvents, news, categories, eventCount, cityRows, tickets] = await Promise.all([
    Event.findAll({ where: { ...upcoming(), featured: true }, include: [Category, TicketType], order: [["startsAt", "ASC"]], limit: 3 }),
    Event.findAll({ where: upcoming(), include: [Category, TicketType], order: [["startsAt", "ASC"]], limit: 8 }),
    News.findAll({ where: publishedNews(), order: [["publishedAt", "DESC"]], limit: 3 }),
    Category.findAll({
      order: [["sortOrder", "ASC"]],
      include: [{ model: Event, attributes: ["id"], where: upcoming(), required: false }],
    }),
    Event.count({ where: upcoming() }),
    Event.findAll({ attributes: ["city"], where: upcoming(), group: ["city"] }),
    Ticket.count({ where: { status: "valid" } }),
  ]);
  const stats = { events: eventCount, cities: cityRows.length, tickets };
  // En çok satanlar herkese; kişiye özel öneriler yalnızca üye ve VIP'lere
  const [topSellers, recommended] = await Promise.all([
    reco.bestsellers({ days: 7, limit: 4 }),
    req.user && !isStaff(req.user) ? reco.recommendFor(req.user, { limit: 4 }) : null,
  ]);
  res.render("site/home", { title: "Ana Sayfa", featured, upcomingEvents, news, categories, stats, topSellers, recommended });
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

  const past = req.query.gecmis === "1"; // geçmiş etkinlikler (değerlendirmeleriyle)
  const now = new Date();
  const where = past ? { published: true, startsAt: { [Op.lte]: now } } : upcoming();
  if (q) where.title = { [Op.like]: `%${q}%` };
  if (city) where.city = city;

  // Tarih aralığı (yalnızca yaklaşan etkinliklerde): alt sınır "şimdi"den önce olamaz
  if (!past) {
    const range = dateRange(preset, fromStr, toStr);
    if (range.from && range.from > now) where.startsAt = { [Op.gte]: range.from };
    if (range.to) where.startsAt = { ...where.startsAt, [Op.lt]: range.to };
  }

  let category = null;
  if (categorySlug) {
    category = await Category.findOne({ where: { slug: categorySlug } });
    if (!category) return next();
    where.categoryId = category.id;
  }

  const [events, cityRows] = await Promise.all([
    Event.findAll({ where, include: [Category, TicketType], order: [["startsAt", past ? "DESC" : "ASC"]] }),
    Event.findAll({ attributes: ["city"], where: past ? { published: true } : upcoming(), group: ["city"], order: [["city", "ASC"]] }),
  ]);
  if (past) {
    const ratings = await ratingsFor(events.map((e) => e.id));
    events.forEach((e) => { if (ratings[e.id]) { e.avgRating = ratings[e.id].avg; e.reviewCount = ratings[e.id].count; } });
  }
  res.render("site/events", {
    title: past ? "Geçmiş Etkinlikler" : category ? category.name : "Tüm Etkinlikler",
    events, category, q, city, cities: cityRows.map((r) => r.city), past,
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

  const [questions, gallery, news, userTicketCount, similar] = await Promise.all([
    Question.findAll({ where: questionWhere, include: [{ model: User, attributes: ["name"] }], order: [["createdAt", "DESC"]] }),
    GalleryImage.findAll({ where: { eventId: event.id }, order: [["createdAt", "DESC"]], limit: 8 }),
    News.findAll({ where: { eventId: event.id, ...publishedNews() }, order: [["publishedAt", "DESC"]], limit: 3 }),
    req.user ? sale.userTicketsForEvent(req.user.id, event.id) : 0,
    reco.similarTo(event, { limit: 4 }),
  ]);

  // Değerlendirmeler, satış alarmı
  const phase = sale.eventPhase(event);
  const isMember = req.user && !isStaff(req.user);
  const [reviews, alert, canReview] = await Promise.all([
    Review.findAll({ where: { eventId: event.id }, include: [{ model: User, attributes: ["name", "role"] }], order: [["createdAt", "DESC"]] }),
    isMember ? SaleAlert.findOne({ where: { userId: req.user.id, eventId: event.id } }) : null,
    isMember && phase === "past" ? hasTicketFor(req.user.id, event.id) : false,
  ]);
  const ratingDist = [0, 0, 0, 0, 0, 0];
  reviews.forEach((r) => { ratingDist[r.rating] += 1; });
  const avgRating = reviews.length ? reviews.reduce((s, r) => s + r.rating, 0) / reviews.length : 0;
  const myReview = req.user ? reviews.find((r) => r.userId === req.user.id) : null;

  // Bilet türü başına kullanıcının alabileceği adet (bekleme listesinden başkalarına ayrılanlar düşülür)
  // ve kullanıcının bekleme listesi durumu
  const typeIds = event.TicketTypes.map((t) => t.id);
  const held = await waitlist.heldCounts(typeIds);
  const myEntries = isMember
    ? await WaitlistEntry.findAll({ where: { userId: req.user.id, ticketTypeId: typeIds, status: { [Op.in]: ["waiting", "offered"] } } })
    : [];
  const availability = {};
  const myWait = {};
  for (const tt of event.TicketTypes) {
    const entry = myEntries.find((e) => e.ticketTypeId === tt.id);
    const ownOffer = entry && entry.status === "offered" && new Date(entry.expiresAt) > new Date() ? 1 : 0;
    availability[tt.id] = Math.max(0, tt.capacity - tt.sold - (held[tt.id] || 0) + ownOffer);
    if (entry) {
      const position = entry.status === "waiting"
        ? await WaitlistEntry.count({ where: { ticketTypeId: tt.id, status: "waiting", createdAt: { [Op.lte]: entry.createdAt } } })
        : 0;
      myWait[tt.id] = { status: entry.status, expiresAt: entry.expiresAt, position };
    }
  }

  const limit = req.user ? sale.PER_EVENT_LIMIT[req.user.role] || 0 : 0;
  res.render("site/event", {
    title: event.title,
    event,
    viewers: phase === "past" ? 0 : trackViewer(event.id, req), // şu an bu sayfaya bakan kişi sayısı
    questions,
    gallery,
    news,
    phase,
    block: sale.purchaseBlock(event, req.user),
    limit,
    userTicketCount,
    remainingLimit: Math.max(0, limit - userTicketCount),
    hasVipTickets: event.TicketTypes.some((t) => t.vipOnly),
    similar,
    reviews, ratingDist, avgRating, myReview, canReview,
    availability, myWait, isSeated: seats.isSeated, GROUP_MIN: sale.GROUP_MIN, GROUP_RATE: sale.GROUP_RATE,
    alerted: Boolean(alert),
    shareUrl: `${req.protocol}://${req.get("host")}/etkinlik/${event.slug}`,
  });
};

// /haberler?tur=duyuru|haber&sayfa=2
exports.newsList = async (req, res) => {
  const type = ["duyuru", "haber"].includes(req.query.tur) ? req.query.tur : "";
  const where = publishedNews();
  if (type) where.isAnnouncement = type === "duyuru";
  const total = await News.count({ where });
  const pages = Math.max(1, Math.ceil(total / NEWS_PER_PAGE));
  const page = Math.min(pages, Math.max(1, parseInt(req.query.sayfa, 10) || 1));
  const news = await News.findAll({
    where,
    include: [{ model: Event, attributes: ["title", "slug"] }],
    order: [["publishedAt", "DESC"], ["id", "DESC"]],
    limit: NEWS_PER_PAGE,
    offset: (page - 1) * NEWS_PER_PAGE,
  });
  res.render("site/news-list", { title: "Duyurular & Haberler", news, type, page, pages, total });
};

exports.newsDetail = async (req, res, next) => {
  // Yönetici ve editör, yayın tarihi gelmemiş duyuruyu önizleyebilir; ziyaretçiler göremez
  const where = { slug: req.params.slug, ...(isStaff(req.user) ? {} : publishedNews()) };
  const item = await News.findOne({ where, include: [{ model: Event, include: [Category, TicketType] }] });
  if (!item) return next();
  const others = await News.findAll({ where: { id: { [Op.ne]: item.id }, ...publishedNews() }, order: [["publishedAt", "DESC"]], limit: 4 });
  res.render("site/news-detail", { title: item.title, item, others, scheduled: new Date(item.publishedAt) > new Date() });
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
  const [categories, events, pastEvents, news] = await Promise.all([
    Category.findAll({ order: [["sortOrder", "ASC"]] }),
    Event.findAll({ where: upcoming(), include: [Category], order: [["startsAt", "ASC"]] }),
    Event.findAll({ where: { published: true, startsAt: { [Op.lte]: new Date() } }, include: [Category], order: [["startsAt", "DESC"]] }),
    News.findAll({ where: publishedNews(), order: [["publishedAt", "DESC"]] }),
  ]);
  res.render("site/sitemap", { title: "Site Haritası", categories, events, pastEvents, news });
};

// Arama motorları için XML site haritası
exports.sitemapXml = async (req, res) => {
  const base = `${req.protocol}://${req.get("host")}`;
  const [categories, events, news] = await Promise.all([
    Category.findAll(),
    Event.findAll({ where: { published: true } }), // yaklaşan ve geçmiş (değerlendirmeleriyle)
    News.findAll({ where: publishedNews() }),
  ]);
  // Her adres için son güncellenme tarihi (lastmod) ve önem derecesi (priority)
  const day = (d) => new Date(d).toISOString().slice(0, 10);
  const urls = [
    ...["/", "/etkinlikler", "/takvim", "/haberler", "/galeri", "/soru-cevap"].map((loc) => ({ loc, priority: "0.8" })),
    ...["/etkinlikler?gecmis=1", "/vip", "/site-haritasi", "/giris", "/kayit"].map((loc) => ({ loc, priority: "0.4" })),
    ...categories.map((c) => ({ loc: `/kategori/${c.slug}`, lastmod: day(c.updatedAt), priority: "0.6" })),
    ...events.map((e) => ({ loc: `/etkinlik/${e.slug}`, lastmod: day(e.updatedAt), priority: new Date(e.startsAt) > new Date() ? "0.9" : "0.3" })),
    ...news.map((n) => ({ loc: `/haber/${n.slug}`, lastmod: day(n.updatedAt), priority: "0.5" })),
  ];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
    .map((u) => `  <url><loc>${base}${u.loc.replace(/&/g, "&amp;")}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ""}<priority>${u.priority}</priority></url>`)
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

// Aylık etkinlik takvimi: /takvim?ay=2026-12
exports.calendar = async (req, res) => {
  const now = new Date();
  const m = /^(d{4})-(d{2})$/.exec(str(req.query.ay, 7));
  let year = m ? Number(m[1]) : now.getFullYear();
  let month = m ? Number(m[2]) - 1 : now.getMonth();
  if (month < 0 || month > 11 || year < 2000 || year > 2100) { year = now.getFullYear(); month = now.getMonth(); }

  const first = new Date(year, month, 1);
  const next = new Date(year, month + 1, 1);
  const events = await Event.findAll({
    where: { published: true, startsAt: { [Op.gte]: first, [Op.lt]: next } },
    include: [Category],
    order: [["startsAt", "ASC"]],
  });

  // Takvim hücreleri (hafta pazartesi başlar)
  const cells = [];
  const offset = (first.getDay() + 6) % 7;
  for (let i = 0; i < offset; i++) cells.push(null);
  const days = new Date(year, month + 1, 0).getDate();
  for (let d = 1; d <= days; d++) {
    const date = new Date(year, month, d);
    cells.push({
      day: d,
      isToday: date.toDateString() === now.toDateString(),
      isPast: date < new Date(now.getFullYear(), now.getMonth(), now.getDate()),
      events: events.filter((e) => new Date(e.startsAt).getDate() === d),
    });
  }
  while (cells.length % 7) cells.push(null);

  const ym = (y, mo) => `${y}-${String(mo + 1).padStart(2, "0")}`;
  res.render("site/calendar", {
    title: "Etkinlik Takvimi",
    cells,
    events,
    monthLabel: first.toLocaleDateString("tr-TR", { month: "long", year: "numeric" }),
    prev: ym(month === 0 ? year - 1 : year, (month + 11) % 12),
    next: ym(month === 11 ? year + 1 : year, (month + 1) % 12),
    current: ym(now.getFullYear(), now.getMonth()),
    isCurrent: year === now.getFullYear() && month === now.getMonth(),
  });
};

// Arama motorlarına hangi sayfaların taranmayacağını ve site haritasının yerini bildirir
exports.robots = (req, res) => {
  const base = `${req.protocol}://${req.get("host")}`;
  res.type("text/plain").send([
    "User-agent: *",
    "Disallow: /admin",
    "Disallow: /api",
    "Disallow: /odeme",
    "Disallow: /biletlerim",
    "Disallow: /bilet/",
    "Disallow: /profil",
    "Disallow: /bildirimler",
    "Disallow: /sifre-sifirla",
    "",
    `Sitemap: ${base}/sitemap.xml`,
    "",
  ].join("\n"));
};

// Üye kendi sorusunu (cevaplanmış ya da bekleyen) silebilir; başkasının sorusuna dokunamaz
exports.deleteOwnQuestion = async (req, res, next) => {
  const q = await Question.findByPk(req.params.id, { include: [{ model: Event, attributes: ["slug"] }] });
  if (!q || q.userId !== req.user.id) return next(); // başkasının sorusu: 404
  const back = q.Event ? `/etkinlik/${q.Event.slug}#sorular` : "/soru-cevap";
  await q.destroy();
  req.flash("success", "Sorunuz silindi.");
  res.redirect(req.get("Referrer") || back);
};
