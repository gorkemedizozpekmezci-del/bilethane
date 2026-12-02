// Ziyaretçi sayacı ve online kullanıcı sayısı
// - Ziyaretçi sayacı: her yeni oturum (tarayıcı) bir kez sayılır, toplam değer veritabanında tutulur.
// - Online kullanıcı: son 5 dakika içinde istek yapan oturumlar bellekte tutulur.
const { Counter } = require("../model");

const ONLINE_WINDOW_MS = 5 * 60 * 1000;
const online = new Map(); // sessionID -> { lastSeen, userId }

function forget(sessionId) {
  online.delete(sessionId);
}

function onlineStats() {
  const limit = Date.now() - ONLINE_WINDOW_MS;
  let members = 0;
  for (const [id, info] of online) {
    if (info.lastSeen < limit) online.delete(id);
    else if (info.userId) members++;
  }
  return { total: online.size, members, guests: online.size - members };
}

async function counters(req, res, next) {
  if (!req.session.counted) {
    req.session.counted = true;
    await Counter.increment("value", { by: 1, where: { name: "visitors" } });
  }
  online.set(req.sessionID, { lastSeen: Date.now(), userId: req.user ? req.user.id : null });

  const visitors = await Counter.findByPk("visitors");
  res.locals.visitorCount = visitors ? visitors.value : 0;
  res.locals.online = onlineStats();
  next();
}

module.exports = { counters, forget, onlineStats };
