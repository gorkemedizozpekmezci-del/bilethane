// Öneri sistemi: en çok satanlar, kişiye özel öneriler ve benzer etkinlikler
const { Op } = require("sequelize");
const { Event, Category, TicketType, Ticket, Order, Favorite } = require("../model");

const upcomingWhere = () => ({ published: true, startsAt: { [Op.gt]: new Date() } });
const cardInclude = [Category, TicketType];

// Son `days` günde satılan bilet sayısı: { eventId: adet }
async function salesByEvent(days) {
  const since = new Date(Date.now() - days * 86400000);
  const rows = await Ticket.findAll({
    attributes: ["id"],
    where: { status: "valid", createdAt: { [Op.gte]: since } },
    include: [{ model: Order, attributes: ["eventId"], where: { status: "paid" } }],
    raw: true,
  });
  const counts = {};
  for (const r of rows) counts[r["Order.eventId"]] = (counts[r["Order.eventId"]] || 0) + 1;
  return counts;
}

// Son 7 günde en çok bilet satılan (henüz gerçekleşmemiş) etkinlikler
async function bestsellers({ days = 7, limit = 4 } = {}) {
  const counts = await salesByEvent(days);
  const ids = Object.keys(counts).map(Number);
  if (!ids.length) return [];
  const events = await Event.findAll({ where: { ...upcomingWhere(), id: ids }, include: cardInclude });
  events.forEach((e) => { e.recentSales = counts[e.id]; });
  return events.sort((a, b) => b.recentSales - a.recentSales).slice(0, limit);
}

// Popüler etkinlikler (son 30 gün satışına göre), yetmezse en yakın tarihliler
async function popular({ limit = 4, excludeIds = [] } = {}) {
  const counts = await salesByEvent(30);
  const events = await Event.findAll({ where: { ...upcomingWhere(), id: { [Op.notIn]: excludeIds.length ? excludeIds : [0] } }, include: cardInclude, order: [["startsAt", "ASC"]] });
  return events.sort((a, b) => (counts[b.id] || 0) - (counts[a.id] || 0) || a.startsAt - b.startsAt).slice(0, limit);
}

// Kişiye özel öneriler: kullanıcının bilet aldığı ve favorilediği etkinliklerin kategorisi ve şehri puanlanır.
// Kategori eşleşmesi 3 puan, şehir eşleşmesi 2 puan (her geçmiş etkinlik için). Bileti alınmış etkinlikler önerilmez.
async function recommendFor(user, { limit = 4 } = {}) {
  const [orders, favorites] = await Promise.all([
    Order.findAll({ where: { userId: user.id, status: "paid" }, include: [{ model: Event, attributes: ["id", "categoryId", "city"] }] }),
    Favorite.findAll({ where: { userId: user.id }, include: [{ model: Event, attributes: ["id", "categoryId", "city"] }] }),
  ]);
  const catScore = {};
  const cityScore = {};
  const owned = new Set();
  for (const o of orders) {
    owned.add(o.Event.id);
    catScore[o.Event.categoryId] = (catScore[o.Event.categoryId] || 0) + 3;
    cityScore[o.Event.city] = (cityScore[o.Event.city] || 0) + 2;
  }
  for (const f of favorites) {
    catScore[f.Event.categoryId] = (catScore[f.Event.categoryId] || 0) + 2;
    cityScore[f.Event.city] = (cityScore[f.Event.city] || 0) + 1;
  }
  if (!Object.keys(catScore).length) return { personal: false, events: await popular({ limit }) };

  const counts = await salesByEvent(30);
  const candidates = await Event.findAll({ where: upcomingWhere(), include: cardInclude });
  const scored = candidates
    .filter((e) => !owned.has(e.id))
    .map((e) => {
      const c = catScore[e.categoryId] || 0;
      const s = cityScore[e.city] || 0;
      e.recoScore = c + s + Math.min(1, (counts[e.id] || 0) / 50); // küçük popülerlik katkısı
      if (c && s) e.recoReason = `${e.Category.name} ve ${e.city} sevenlere`;
      else if (c) e.recoReason = `${e.Category.name} etkinliklerine ilginiz için`;
      else if (s) e.recoReason = `${e.city} etkinliklerine ilginiz için`;
      return e;
    })
    .filter((e) => e.recoReason)
    .sort((a, b) => b.recoScore - a.recoScore || a.startsAt - b.startsAt)
    .slice(0, limit);

  if (scored.length < limit) {
    const fill = await popular({ limit: limit - scored.length, excludeIds: [...owned, ...scored.map((e) => e.id)] });
    fill.forEach((e) => { e.recoReason = "Popüler"; });
    scored.push(...fill);
  }
  return { personal: true, events: scored };
}

// Benzer etkinlikler: önce aynı kategori, sonra aynı şehir
async function similarTo(event, { limit = 4 } = {}) {
  const base = { ...upcomingWhere(), id: { [Op.ne]: event.id } };
  const sameCat = await Event.findAll({ where: { ...base, categoryId: event.categoryId }, include: cardInclude, order: [["startsAt", "ASC"]], limit });
  if (sameCat.length >= limit) return sameCat;
  const sameCity = await Event.findAll({
    where: { ...base, city: event.city, id: { [Op.notIn]: [event.id, ...sameCat.map((e) => e.id)] } },
    include: cardInclude, order: [["startsAt", "ASC"]], limit: limit - sameCat.length,
  });
  return [...sameCat, ...sameCity];
}

module.exports = { bestsellers, popular, recommendFor, similarTo };
