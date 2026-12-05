// Bekleme listesi: tükenen bilet türünde yer açılınca sıradaki üyeye 24 saatliğine 1 bilet ayrılır.
// Ayrılan (offered) biletler diğer kullanıcılara satılmaz; süresi dolarsa sıradakine geçer.
const { Op } = require("sequelize");
const { WaitlistEntry, TicketType, Event } = require("../model");
const { notify } = require("./notify");

const OFFER_HOURS = 24;

const activeOfferWhere = (now = new Date()) => ({ status: "offered", expiresAt: { [Op.gt]: now } });

// Bilet türü başına aktif ayırma sayısı: { typeId: adet }
async function heldCounts(typeIds, transaction) {
  if (!typeIds.length) return {};
  const rows = await WaitlistEntry.findAll({ where: { ...activeOfferWhere(), ticketTypeId: typeIds }, attributes: ["ticketTypeId", "userId"], raw: true, transaction });
  const out = {};
  for (const r of rows) out[r.ticketTypeId] = (out[r.ticketTypeId] || 0) + 1;
  return out;
}

// Kullanıcının bu bilet türünde aktif ayırması var mı?
async function hasOffer(userId, ticketTypeId, transaction) {
  if (!userId) return false;
  return Boolean(await WaitlistEntry.findOne({ where: { ...activeOfferWhere(), userId, ticketTypeId }, transaction }));
}

// Kullanıcı için satın alınabilir bilet sayısı (başkalarına ayrılanlar düşülür, kendi ayırması eklenir)
async function availableFor(tt, userId, transaction) {
  const held = (await heldCounts([tt.id], transaction))[tt.id] || 0;
  const own = (await hasOffer(userId, tt.id, transaction)) ? 1 : 0;
  return Math.max(0, tt.capacity - tt.sold - held + own);
}

// Yer açıldığında sıradakilere teklif gönder
async function offerFreed(ticketTypeId, transaction) {
  const tt = await TicketType.findByPk(ticketTypeId, { include: [Event], transaction });
  if (!tt || new Date(tt.Event.startsAt) <= new Date()) return 0;
  const held = (await heldCounts([tt.id], transaction))[tt.id] || 0;
  const free = tt.capacity - tt.sold - held;
  if (free <= 0) return 0;
  const waiting = await WaitlistEntry.findAll({ where: { ticketTypeId: tt.id, status: "waiting" }, order: [["createdAt", "ASC"], ["id", "ASC"]], limit: free, transaction });
  const now = new Date();
  for (const w of waiting) {
    await w.update({ status: "offered", offeredAt: now, expiresAt: new Date(now.getTime() + OFFER_HOURS * 3600 * 1000) }, { transaction });
    await notify(w.userId, {
      type: "waitlist",
      title: `Sıra size geldi: ${tt.Event.title}`,
      body: `"${tt.name}" için 1 bilet ${OFFER_HOURS} saatliğine size ayrıldı. Süre dolmadan satın alın.`,
      link: `/etkinlik/${tt.Event.slug}`,
    }, transaction);
  }
  return waiting.length;
}

// Süresi dolan ayırmaları kapat ve yeri sıradakine aktar
async function expireOffers(now = new Date()) {
  const expired = await WaitlistEntry.findAll({ where: { status: "offered", expiresAt: { [Op.lte]: now } }, include: [{ model: TicketType, include: [Event] }] });
  const types = new Set();
  for (const e of expired) {
    await e.update({ status: "expired" });
    types.add(e.ticketTypeId);
    await notify(e.userId, {
      type: "waitlist",
      title: `Bilet ayırma süresi doldu: ${e.TicketType.Event.title}`,
      body: "Size ayrılan bilet sıradaki kişiye aktarıldı. İsterseniz bekleme listesine tekrar katılabilirsiniz.",
      link: `/etkinlik/${e.TicketType.Event.slug}`,
    });
  }
  for (const id of types) await offerFreed(id);
  return expired.length;
}

// Satın alma sonrası kullanıcının bu türdeki kaydını kapat
async function markDone(userId, ticketTypeId, transaction) {
  await WaitlistEntry.update({ status: "done" }, { where: { userId, ticketTypeId, status: { [Op.in]: ["waiting", "offered"] } }, transaction });
}

module.exports = { OFFER_HOURS, heldCounts, hasOffer, availableFor, offerFreed, expireOffers, markDone, activeOfferWhere };
