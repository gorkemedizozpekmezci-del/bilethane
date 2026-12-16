// Bilet satış kuralları
const crypto = require("crypto");
const { Ticket, Order, Coupon, Category } = require("../model");
const { money, roleLabel } = require("./format");

// Bir kullanıcının tek etkinlik için alabileceği en fazla bilet sayısı
const PER_EVENT_LIMIT = { user: 4, vip: 10 };
// Etkinliğe bu kadar saatten az kaldıysa sipariş iptal edilemez
const CANCEL_HOURS = 24;
// VIP üyelik ücreti (simülasyon)
const VIP_PRICE = 499;
// Grup indirimi: tek siparişte bu kadar ve üzeri bilette yüzde indirim
const GROUP_MIN = 4;
const GROUP_RATE = 10;
// Sadakat puanı: her POINT_EVERY_TL ₺ ödemeye 1 puan; 1 puan = 1 ₺; puanla en fazla tutarın yarısı ödenebilir
const POINT_EVERY_TL = 20;
const POINTS_MAX_RATIO = 0.5;
// Toplam harcaması bu tutarı geçen normal üye otomatik olarak VIP olur
const AUTO_VIP_SPEND = 10000;

// Etkinliğin satış aşaması:
// soon    -> satış henüz başlamadı
// presale -> yalnızca VIP üyelere özel ön satış
// onsale  -> herkese açık satış
// past    -> etkinlik geçti
function eventPhase(event, now = new Date()) {
  if (new Date(event.startsAt) <= now) return "past";
  if (new Date(event.saleStartsAt) <= now) return "onsale";
  if (event.presaleStartsAt && new Date(event.presaleStartsAt) <= now) return "presale";
  return "soon";
}

// Kullanıcı bu etkinlikten bilet alamıyorsa nedenini döndürür, alabiliyorsa null.
function purchaseBlock(event, user, now = new Date()) {
  const phase = eventPhase(event, now);
  if (phase === "past") return { code: "past", message: "Bu etkinlik sona erdi." };
  if (!user) return { code: "login", message: "Bilet satın almak için giriş yapın veya üye olun." };
  if (user.role === "admin" || user.role === "editor") return { code: "admin", message: "Yönetici ve editör hesaplarıyla bilet satın alınamaz." };
  if (phase === "soon") return { code: "soon", message: "Bu etkinliğin satışı henüz başlamadı." };
  if (phase === "presale" && user.role !== "vip") {
    return { code: "presale", message: "Şu anda yalnızca VIP üyelere özel ön satış yapılıyor. Genel satış başladığında bilet alabilirsiniz." };
  }
  return null;
}

// ---- Erken kuşak fiyatı ----
// Bilet türünün ilk earlyQuota bileti earlyPrice'tan satılır. Örn. ilk 500 bilet 680 ₺, sonra 850 ₺.
// Kaç erken kuşak bileti kaldı?
function earlyLeft(tt) {
  if (tt.earlyPrice == null || !tt.earlyQuota || tt.earlyPrice >= tt.price) return 0;
  return Math.max(0, tt.earlyQuota - tt.sold);
}
// Şu anki (sıradaki biletin) fiyatı
const currentPrice = (tt) => (earlyLeft(tt) > 0 ? tt.earlyPrice : tt.price);
// qty adet biletin tek tek fiyatları: önce kalan erken kuşak biletler, sonra normal fiyat
function linePrices(tt, qty) {
  const early = Math.min(qty, earlyLeft(tt));
  return Array.from({ length: qty }, (_, i) => (i < early ? tt.earlyPrice : tt.price));
}

// Kartlarda "başlayan fiyatlarla" gösterilecek en düşük fiyat (önce VIP olmayan biletler)
function minPrice(types = []) {
  const normal = types.filter((t) => !t.vipOnly);
  const pool = normal.length ? normal : types;
  if (!pool.length) return null;
  return Math.min(...pool.map(currentPrice));
}

function capacityInfo(types = []) {
  const capacity = types.reduce((s, t) => s + t.capacity, 0);
  const sold = types.reduce((s, t) => s + t.sold, 0);
  return { capacity, sold, left: capacity - sold, percent: capacity ? Math.round((sold / capacity) * 100) : 0 };
}

// Kullanıcının bu etkinlik için daha önce aldığı (iptal edilmemiş) bilet sayısı
async function userTicketsForEvent(userId, eventId, transaction) {
  return Ticket.count({
    where: { status: "valid" },
    include: [{ model: Order, where: { userId, eventId }, attributes: [] }],
    transaction,
  });
}

// Okunması kolay rastgele kod (0, O, 1, I gibi karışan karakterler yok)
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function makeCode(length, prefix = "") {
  const bytes = crypto.randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i++) out += CODE_CHARS[bytes[i] % CODE_CHARS.length];
  return prefix + out;
}

// Kupon doğrulama. Sonuç: { ok, coupon, discount } veya { ok:false, message }
async function checkCoupon(code, { user, event, subtotal, transaction }) {
  const fail = (message) => ({ ok: false, message });
  const clean = String(code || "").trim().toUpperCase();
  if (!clean) return fail("Lütfen bir kupon kodu girin.");
  if (!user || !["user", "vip"].includes(user.role)) return fail("Kuponları yalnızca üyeler kullanabilir.");

  const coupon = await Coupon.findOne({ where: { code: clean }, include: [Category], transaction });
  if (!coupon || !coupon.active) return fail("Geçersiz kupon kodu.");
  if (coupon.expiresAt && new Date(coupon.expiresAt) < new Date()) return fail("Bu kuponun süresi dolmuş.");
  if (coupon.usageLimit !== null && coupon.usedCount >= coupon.usageLimit) return fail("Bu kuponun kullanım limiti dolmuş.");
  if (coupon.vipOnly && user.role !== "vip") return fail("Bu kupon yalnızca VIP üyelere özeldir.");
  if (coupon.categoryId && coupon.categoryId !== event.categoryId) {
    return fail(`Bu kupon yalnızca "${coupon.Category ? coupon.Category.name : "belirli"}" kategorisindeki etkinliklerde geçerlidir.`);
  }
  if (subtotal < coupon.minTotal) return fail(`Bu kupon en az ${money(coupon.minTotal)} tutarındaki siparişlerde geçerlidir.`);

  const usedBefore = await Order.count({ where: { userId: user.id, couponId: coupon.id, status: "paid" }, transaction });
  if (usedBefore) return fail("Bu kuponu daha önce kullandınız. Her kupon kişi başı bir kez kullanılabilir.");

  const discount = coupon.discountType === "percent"
    ? Math.round((subtotal * coupon.value) / 100)
    : Math.min(coupon.value, subtotal);
  return { ok: true, coupon, discount };
}

function limitText(role) {
  return `${roleLabel(role)} olarak bir etkinlik için en fazla ${PER_EVENT_LIMIT[role] || 0} bilet alabilirsiniz`;
}

module.exports = {
  PER_EVENT_LIMIT, CANCEL_HOURS, VIP_PRICE, GROUP_MIN, GROUP_RATE, POINT_EVERY_TL, POINTS_MAX_RATIO, AUTO_VIP_SPEND,
  eventPhase, purchaseBlock, minPrice, earlyLeft, currentPrice, linePrices, capacityInfo, userTicketsForEvent, makeCode, checkCoupon, limitText,
};
