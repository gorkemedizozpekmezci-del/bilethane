// JSON API: sitenin verilerini JSON olarak sunar. Sayfalardaki fetch + async/await kodları bu adresleri kullanır.
// Tüm yanıtlar application/json'dır; hatalar { error: "..." } biçimindedir.
const { Op } = require("sequelize");
const {
  Event, Category, TicketType, Ticket, Favorite, Notification, Review,
} = require("../model");
const sale = require("../helpers/sale");
const seats = require("../helpers/seats");
const waitlist = require("../helpers/waitlist");
const weather = require("../helpers/weather");
const { trackViewer } = require("../middleware/counters");

const upcoming = () => ({ published: true, startsAt: { [Op.gt]: new Date() } });
const str = (v, max = 100) => (typeof v === "string" ? v.trim().slice(0, max) : "");

// Etkinliği JSON'a çevir (yalnızca herkese açık alanlar)
function eventJson(e) {
  const cap = sale.capacityInfo(e.TicketTypes || []);
  return {
    id: e.id,
    title: e.title,
    slug: e.slug,
    url: `/etkinlik/${e.slug}`,
    summary: e.summary,
    venue: e.venue,
    city: e.city,
    startsAt: e.startsAt,
    phase: sale.eventPhase(e), // soon | presale | onsale | past
    image: e.image,
    minPrice: sale.minPrice(e.TicketTypes || []),
    capacity: cap.capacity,
    sold: cap.sold,
    category: e.Category ? { name: e.Category.name, slug: e.Category.slug, color: e.Category.color, icon: e.Category.icon } : null,
    location: e.latitude && e.longitude ? { lat: e.latitude, lng: e.longitude } : null,
  };
}

// GET /api — kullanılabilir uç noktaların listesi
exports.index = (req, res) => {
  res.json({
    name: "BiletHane JSON API",
    endpoints: [
      { method: "GET", path: "/api/kategoriler", description: "Kategoriler ve yaklaşan etkinlik sayıları" },
      { method: "GET", path: "/api/etkinlikler?q=&kategori=&sehir=&limit=", description: "Yaklaşan etkinlikler (arama ve filtre)" },
      { method: "GET", path: "/api/etkinlikler/:slug", description: "Etkinlik detayı, bilet türleri ve kalan yerler" },
      { method: "GET", path: "/api/etkinlikler/:slug/koltuklar/:typeId", description: "Numaralı koltuk düzeni ve dolu koltuklar" },
      { method: "GET", path: "/api/etkinlikler/:slug/hava", description: "Etkinlik saatindeki hava tahmini (Open-Meteo, 16 gün kala)" },
      { method: "GET", path: "/api/etkinlikler/:slug/izleyenler", description: "Şu an bu etkinliğin sayfasına bakan kişi sayısı" },
      { method: "GET", path: "/api/bildirimler", description: "Okunmamış bildirim sayısı ve son bildirimler (giriş gerekir)" },
      { method: "POST", path: "/api/favoriler/:eventId", description: "Favoriye ekle/çıkar (giriş ve X-CSRF-Token başlığı gerekir)" },
    ],
  });
};

// GET /api/kategoriler
exports.categories = async (req, res) => {
  const cats = await Category.findAll({
    order: [["sortOrder", "ASC"]],
    include: [{ model: Event, attributes: ["id"], where: upcoming(), required: false }],
  });
  res.json(cats.map((c) => ({ id: c.id, name: c.name, slug: c.slug, icon: c.icon, color: c.color, url: `/kategori/${c.slug}`, upcomingEvents: c.Events.length })));
};

// GET /api/etkinlikler
exports.events = async (req, res) => {
  const q = str(req.query.q);
  const city = str(req.query.sehir, 60);
  const categorySlug = str(req.query.kategori, 80);
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const where = upcoming();
  if (q) where.title = { [Op.like]: `%${q}%` };
  if (city) where.city = city;
  if (categorySlug) {
    const cat = await Category.findOne({ where: { slug: categorySlug } });
    if (!cat) return res.json({ count: 0, events: [] });
    where.categoryId = cat.id;
  }
  const events = await Event.findAll({ where, include: [Category, TicketType], order: [["startsAt", "ASC"]], limit });
  res.json({ count: events.length, events: events.map(eventJson) });
};

// GET /api/etkinlikler/:slug
exports.eventDetail = async (req, res) => {
  const e = await Event.findOne({ where: { slug: req.params.slug, published: true }, include: [Category, TicketType] });
  if (!e) return res.status(404).json({ error: "Etkinlik bulunamadı." });
  const held = await waitlist.heldCounts(e.TicketTypes.map((t) => t.id));
  const reviews = await Review.findAll({ where: { eventId: e.id }, attributes: ["rating"], raw: true });
  res.json({
    ...eventJson(e),
    description: e.description,
    presaleStartsAt: e.presaleStartsAt,
    saleStartsAt: e.saleStartsAt,
    rating: reviews.length ? { average: Number((reviews.reduce((s, r) => s + r.rating, 0) / reviews.length).toFixed(2)), count: reviews.length } : null,
    ticketTypes: e.TicketTypes.sort((a, b) => a.sortOrder - b.sortOrder).map((t) => ({
      id: t.id,
      name: t.name,
      description: t.description,
      price: t.price,
      currentPrice: sale.currentPrice(t), // erken kuşak varsa düşük fiyat
      earlyBird: t.earlyQuota ? { price: t.earlyPrice, quota: t.earlyQuota, left: sale.earlyLeft(t) } : null,
      vipOnly: t.vipOnly,
      capacity: t.capacity,
      available: Math.max(0, t.capacity - t.sold - (held[t.id] || 0)),
      seated: seats.isSeated(t),
    })),
  });
};

// GET /api/etkinlikler/:slug/hava — etkinlik saatindeki hava tahmini
exports.weather = async (req, res) => {
  const e = await Event.findOne({ where: { slug: req.params.slug, published: true } });
  if (!e) return res.status(404).json({ error: "Etkinlik bulunamadı." });
  res.json({ event: e.slug, startsAt: e.startsAt, venue: e.venue, city: e.city, ...(await weather.forecastFor(e)) });
};

// GET /api/etkinlikler/:slug/izleyenler — sayfa açıkken 15 saniyede bir çağrılır
exports.viewers = async (req, res) => {
  const e = await Event.findOne({ where: { slug: req.params.slug, published: true }, attributes: ["id"] });
  if (!e) return res.status(404).json({ error: "Etkinlik bulunamadı." });
  res.json({ viewers: trackViewer(e.id, req) });
};

// GET /api/etkinlikler/:slug/koltuklar/:typeId
exports.seatMap = async (req, res) => {
  const e = await Event.findOne({ where: { slug: req.params.slug, published: true } });
  if (!e) return res.status(404).json({ error: "Etkinlik bulunamadı." });
  const tt = await TicketType.findOne({ where: { id: parseInt(req.params.typeId, 10), eventId: e.id } });
  if (!tt || !seats.isSeated(tt)) return res.status(404).json({ error: "Bu bilet türünde numaralı koltuk yok." });
  const taken = await Ticket.findAll({ where: { ticketTypeId: tt.id, status: "valid", seatLabel: { [Op.ne]: null } }, attributes: ["seatLabel"], raw: true });
  res.json({ ticketTypeId: tt.id, rows: tt.seatRows, cols: tt.seatCols, taken: taken.map((t) => t.seatLabel).sort() });
};

// GET /api/bildirimler (giriş gerekir)
exports.notifications = async (req, res) => {
  const [unread, items] = await Promise.all([
    Notification.count({ where: { userId: req.user.id, readAt: null } }),
    Notification.findAll({ where: { userId: req.user.id }, order: [["createdAt", "DESC"]], limit: 10 }),
  ]);
  res.json({
    unread,
    items: items.map((n) => ({ id: n.id, type: n.type, title: n.title, body: n.body, url: `/bildirimler/${n.id}`, read: Boolean(n.readAt), createdAt: n.createdAt })),
  });
};

// POST /api/favoriler/:eventId (giriş + X-CSRF-Token başlığı gerekir)
exports.toggleFavorite = async (req, res) => {
  const e = await Event.findByPk(parseInt(req.params.eventId, 10));
  if (!e) return res.status(404).json({ error: "Etkinlik bulunamadı." });
  const existing = await Favorite.findOne({ where: { userId: req.user.id, eventId: e.id } });
  if (existing) await existing.destroy();
  else await Favorite.create({ userId: req.user.id, eventId: e.id });
  res.json({ eventId: e.id, favorite: !existing, message: existing ? "Favorilerden çıkarıldı." : "Favorilere eklendi." });
};

// API için giriş/rol kontrolü: yönlendirme yerine JSON hata döner
exports.requireMember = (req, res, next) => {
  if (!req.user) return res.status(401).json({ error: "Bu işlem için giriş yapmanız gerekiyor." });
  if (!["user", "vip"].includes(req.user.role)) return res.status(403).json({ error: "Bu işlem yalnızca üyeler içindir." });
  next();
};
exports.requireLogin = (req, res, next) => {
  if (!req.user) return res.status(401).json({ error: "Bu işlem için giriş yapmanız gerekiyor." });
  next();
};
