// CSRF koruması (Synchronizer Token yöntemi)
// Her oturuma rastgele bir token üretilir. GET dışındaki tüm istekler (POST vb.) bu token'ı göndermek zorundadır.
// Normal formlarda gizli alan: <input type="hidden" name="_csrf" value="<%= csrfToken %>">
// Dosya yükleyen (multipart) formlarda gövde henüz okunmadığı için token adres satırında gönderilir:
//   action="/admin/galeri?_csrf=<%= csrfToken %>"
const crypto = require("crypto");

function attachCsrfToken(req, res, next) {
  if (!req.session.csrfToken) {
    req.session.csrfToken = crypto.randomBytes(24).toString("hex");
  }
  res.locals.csrfToken = req.session.csrfToken;
  next();
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function verifyCsrf(req, res, next) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const sent = (req.body && req.body._csrf) || req.query._csrf || req.get("x-csrf-token");
  if (sent && req.session.csrfToken && safeEqual(sent, req.session.csrfToken)) return next();
  if (req.originalUrl.startsWith("/api")) return res.status(403).json({ error: "CSRF doğrulaması başarısız. X-CSRF-Token başlığını gönderin." });
  res.status(403).render("error", {
    title: "Güvenlik doğrulaması başarısız",
    code: 403,
    message: "Form güvenlik doğrulaması (CSRF) başarısız oldu. Sayfayı yenileyip tekrar deneyin.",
  });
}

module.exports = { attachCsrfToken, verifyCsrf };
