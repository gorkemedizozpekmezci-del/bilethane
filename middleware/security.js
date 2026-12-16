// Güvenlik ara katmanları: HTTP güvenlik başlıkları ve giriş denemesi sınırı
// (Harici paket kullanılmadan, ne yaptığı görülebilsin diye elle yazıldı.)

// ---- Güvenlik başlıkları ----
// Content-Security-Policy: sayfanın yalnızca kendi sunucumuzdan script/stil/resim yüklemesine izin verir
// (harita için yalnızca OpenStreetMap iframe'i), başka sitelerin sayfamızı iframe içine almasını engeller.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https: http:", // etkinlik görselleri internetteki adreslerinden (link) de çekilebilir
  "font-src 'self'",
  "connect-src 'self'",
  "frame-src https://www.openstreetmap.org",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join("; ");

function securityHeaders(req, res, next) {
  res.setHeader("Content-Security-Policy", CSP);
  res.setHeader("X-Content-Type-Options", "nosniff"); // tarayıcı dosya türünü tahmin etmesin
  res.setHeader("X-Frame-Options", "SAMEORIGIN"); // tıklama korsanlığına (clickjacking) karşı
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(self), microphone=(), geolocation=()");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  next();
}

// ---- Giriş denemesi sınırı (kaba kuvvet saldırılarına karşı) ----
// Aynı IP + e-posta için 15 dakikada en fazla 5 hatalı giriş; aşılırsa 15 dakika beklenir.
// Aynı IP'den tüm hesaplar için 15 dakikada en fazla 20 hatalı giriş.
const WINDOW_MS = 15 * 60 * 1000;
const MAX_PER_ACCOUNT = 5;
const MAX_PER_IP = 20;
const failures = new Map(); // anahtar -> [zaman damgaları]

function recent(key, now = Date.now()) {
  const list = (failures.get(key) || []).filter((t) => now - t < WINDOW_MS);
  if (list.length) failures.set(key, list);
  else failures.delete(key);
  return list;
}

const keys = (ip, email) => [`acct:${ip}|${email}`, `ip:${ip}`];

// Giriş yapılabilir mi? Engelliyse kalan süreyi (dakika) döndürür.
function loginBlocked(ip, email) {
  const [acct, ipKey] = keys(ip, email);
  const a = recent(acct);
  const b = recent(ipKey);
  if (a.length >= MAX_PER_ACCOUNT || b.length >= MAX_PER_IP) {
    const oldest = Math.min(...(a.length >= MAX_PER_ACCOUNT ? a : b));
    return Math.max(1, Math.ceil((WINDOW_MS - (Date.now() - oldest)) / 60000));
  }
  return 0;
}

function recordFailure(ip, email) {
  const now = Date.now();
  for (const k of keys(ip, email)) failures.set(k, [...recent(k, now), now]);
}

function clearFailures(ip, email) {
  failures.delete(keys(ip, email)[0]);
}

// Kayıt formu için basit sınır: aynı IP'den saatte en fazla 10 kayıt
const registrations = new Map();
function registerBlocked(ip) {
  const now = Date.now();
  const list = (registrations.get(ip) || []).filter((t) => now - t < 3600 * 1000);
  registrations.set(ip, list);
  return list.length >= 10;
}
function recordRegistration(ip) {
  registrations.set(ip, [...(registrations.get(ip) || []), Date.now()]);
}

// Şifre sıfırlama isteği sınırı: aynı IP'den saatte en fazla 5 istek
const resetRequests = new Map();
function resetBlocked(ip) {
  const now = Date.now();
  const list = (resetRequests.get(ip) || []).filter((t) => now - t < 3600 * 1000);
  resetRequests.set(ip, list);
  return list.length >= 5;
}
function recordReset(ip) {
  resetRequests.set(ip, [...(resetRequests.get(ip) || []), Date.now()]);
}

// Testler için sayaçları sıfırla
function resetLimits() {
  failures.clear();
  registrations.clear();
  resetRequests.clear();
}

module.exports = {
  securityHeaders, loginBlocked, recordFailure, clearFailures, registerBlocked, recordRegistration, resetBlocked, recordReset, resetLimits,
  MAX_PER_ACCOUNT, WINDOW_MS,
};
