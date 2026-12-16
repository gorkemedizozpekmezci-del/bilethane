// Ziyaretçi sayacı ve online kullanıcı sayısı
//
// ZİYARETÇİ SAYACI (IP tabanlı):
// - Bir IP adresi 24 saatte yalnızca BİR kez sayılır. Sayfayı yenilemek (F5), başka sayfaya geçmek,
//   başka tarayıcı açmak veya çerezleri silmek sayıyı artırmaz.
// - Aynı IP'den 24 saat sonra tekrar gelinirse yeniden sayılır.
// - Kişisel veriyi korumak için IP'nin kendisi değil, SHA-256 özeti saklanır.
// - Toplam sayı Counters tablosunda, günlük sayılar VisitDays tablosunda tutulur.
//
// ONLINE KULLANICI:
// - Son 5 dakika içinde istek yapan ziyaretçiler bellekte tutulur. Çerezi olan ziyaretçi oturumuyla,
//   çerez saklamayan istemci IP'siyle tanınır; böylece sayfa yenilemek online sayısını şişirmez.
const crypto = require("crypto");
const { Op } = require("sequelize");
const { Counter, Visitor, VisitDay } = require("../model");

// Testlerde 24 saat beklememek için süre ortam değişkeniyle kısaltılabilir
const VISIT_WINDOW_MS = Number(process.env.VISIT_WINDOW_MS) || 24 * 60 * 60 * 1000;
const ONLINE_WINDOW_MS = 5 * 60 * 1000;
const IP_SALT = process.env.IP_SALT || "bilethane-ziyaretci";

const online = new Map(); // anahtar -> { lastSeen, userId }
const recentlyCounted = new Map(); // ipHash -> sayıldığı an (her istekte veritabanına gitmemek için)

// İstemcinin IP adresi (IPv4'ün IPv6 gösterimini ve yerel adresi sadeleştirir)
function clientIp(req) {
  let ip = req.ip || (req.socket && req.socket.remoteAddress) || "";
  if (ip.startsWith("::ffff:")) ip = ip.slice(7);
  if (ip === "::1") ip = "127.0.0.1";
  return ip;
}

const hashIp = (ip) => crypto.createHash("sha256").update(`${IP_SALT}:${ip}`).digest("hex");

// Yerel saate göre gün anahtarı: "2026-12-10"
function dayKey(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// Bu ziyaret sayılmalı mı? (son sayımdan bu yana 24 saat geçtiyse)
const shouldCount = (lastCountedAt, now, windowMs = VISIT_WINDOW_MS) => !lastCountedAt || now - new Date(lastCountedAt).getTime() >= windowMs;

// IP'yi gerekiyorsa say. Aynı anda gelen iki istek çift sayılmasın diye koşullu güncelleme kullanılır.
async function countVisit(req) {
  const ipHash = hashIp(clientIp(req));
  const now = Date.now();
  const cached = recentlyCounted.get(ipHash);
  if (cached && !shouldCount(cached, now)) return false;

  const existing = await Visitor.findByPk(ipHash);
  if (existing && !shouldCount(existing.lastCountedAt, now)) {
    recentlyCounted.set(ipHash, new Date(existing.lastCountedAt).getTime());
    return false;
  }
  if (existing) {
    const [updated] = await Visitor.update(
      { lastCountedAt: new Date(now) },
      { where: { ipHash, lastCountedAt: { [Op.lte]: new Date(now - VISIT_WINDOW_MS) } } },
    );
    if (!updated) return false; // başka bir istek az önce saydı
  } else {
    try {
      await Visitor.create({ ipHash, lastCountedAt: new Date(now) });
    } catch {
      return false; // aynı anda gelen başka bir istek kaydı oluşturdu
    }
  }
  recentlyCounted.set(ipHash, now);
  await Counter.increment("value", { by: 1, where: { name: "visitors" } });
  const [day] = await VisitDay.findOrCreate({ where: { day: dayKey() }, defaults: { count: 0 } });
  await day.increment("count", { by: 1 });
  return true;
}

// Bellekteki eski kayıtları temizle
function prune(now = Date.now()) {
  for (const [k, t] of recentlyCounted) if (shouldCount(t, now)) recentlyCounted.delete(k);
  for (const [k, info] of online) if (info.lastSeen < now - ONLINE_WINDOW_MS) online.delete(k);
}

function forget(sessionId) {
  online.delete(`s:${sessionId}`);
}

function onlineStats() {
  prune();
  let members = 0;
  for (const info of online.values()) if (info.userId) members++;
  return { total: online.size, members, guests: online.size - members };
}

// Çevrimiçi üyeler: [{ userId, lastSeen }] (aynı üye birden çok sekmede/cihazda olsa da bir kez)
function onlineMembers() {
  prune();
  const byUser = new Map();
  for (const info of online.values()) {
    if (info.userId && (!byUser.has(info.userId) || byUser.get(info.userId) < info.lastSeen)) byUser.set(info.userId, info.lastSeen);
  }
  return [...byUser.entries()].map(([userId, lastSeen]) => ({ userId, lastSeen })).sort((a, b) => b.lastSeen - a.lastSeen);
}

// ---- "Şu an X kişi bu etkinliğe bakıyor" ----
// Etkinlik sayfası açık olan her ziyaretçi sayfa açıkken 15 saniyede bir haber verir (AJAX).
// Son VIEWER_WINDOW_MS içinde haber vermeyen (sekmeyi kapatan) ziyaretçi sayıdan düşer.
const VIEWER_WINDOW_MS = Number(process.env.VIEWER_WINDOW_MS) || 45 * 1000;
const eventViewers = new Map(); // eventId -> Map(ziyaretçi anahtarı -> son görülme)

// Ziyaretçiyi bu etkinliğin izleyicisi olarak kaydeder ve şu anki izleyici sayısını döner.
// Ziyaretçi çerezi varsa oturumuyla, yoksa IP özetiyle tanınır (online sayacındaki kuralın aynısı).
function trackViewer(eventId, req, now = Date.now()) {
  if (!eventViewers.has(eventId)) eventViewers.set(eventId, new Map());
  const viewers = eventViewers.get(eventId);
  const ipKey = `ip:${hashIp(clientIp(req))}`;
  if (/(?:^|;\s*)bilethane\.sid=/.test(req.headers.cookie || "")) {
    viewers.delete(ipKey); // ilk (çerezsiz) istekte IP ile kaydedilmişti; aynı kişi iki kez sayılmasın
    viewers.set(`s:${req.sessionID}`, now);
  } else {
    viewers.set(ipKey, now);
  }
  for (const [k, t] of viewers) if (t < now - VIEWER_WINDOW_MS) viewers.delete(k);
  return viewers.size;
}

async function todayVisitors() {
  const d = await VisitDay.findByPk(dayKey());
  return d ? d.count : 0;
}

async function counters(req, res, next) {
  // API ve form gönderimleri ziyaret sayılmaz; yalnızca sayfa görüntülemeleri
  if (req.method === "GET" && !req.path.startsWith("/api")) await countVisit(req);

  // Çerezi olan ziyaretçi oturumuyla, çerezi olmayan IP'siyle tanınır
  const hasCookie = /(?:^|;\s*)bilethane\.sid=/.test(req.headers.cookie || "");
  const ipKey = `ip:${hashIp(clientIp(req))}`;
  if (hasCookie) {
    // Tarayıcının ilk (henüz çerezsiz) isteği IP ile kaydedilmişti; aynı kişiyi iki kez saymamak için sil
    online.delete(ipKey);
    online.set(`s:${req.sessionID}`, { lastSeen: Date.now(), userId: req.user ? req.user.id : null });
  } else {
    online.set(ipKey, { lastSeen: Date.now(), userId: null });
  }

  const [visitors, today] = await Promise.all([Counter.findByPk("visitors"), todayVisitors()]);
  res.locals.visitorCount = visitors ? visitors.value : 0;
  res.locals.todayVisitors = today;
  res.locals.online = onlineStats();
  next();
}

module.exports = { counters, forget, onlineStats, onlineMembers, trackViewer, VIEWER_WINDOW_MS, todayVisitors, hashIp, clientIp, shouldCount, dayKey, VISIT_WINDOW_MS };
