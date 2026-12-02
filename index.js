// BiletHane - Etkinlik bilet satış sitesi
// Express + EJS + Sequelize
const express = require("express");
const path = require("path");
const { sequelize, Counter } = require("./model");
const sessionConfig = require("./middleware/session");
const { attachCsrfToken, verifyCsrf } = require("./middleware/csrf");
const flash = require("./middleware/flash");
const { loadUser } = require("./middleware/auth");
const { counters } = require("./middleware/counters");
const { baseLocals, navLocals } = require("./middleware/locals");

const PORT = process.env.PORT || 3000;
const app = express();

// Görünüm motoru
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));
app.disable("x-powered-by");

// Statik dosyalar (CSS, JS, resimler ve node_modules içindeki Bootstrap vb.)
app.use("/static", express.static(path.join(__dirname, "public")));
app.use("/vendor/bootstrap", express.static(path.join(__dirname, "node_modules/bootstrap/dist")));
app.use("/vendor/bootstrap-icons", express.static(path.join(__dirname, "node_modules/bootstrap-icons/font")));
app.use("/vendor/chart.js", express.static(path.join(__dirname, "node_modules/chart.js/dist")));
app.use("/vendor/fonts/archivo", express.static(path.join(__dirname, "node_modules/@fontsource/archivo")));

// Form verilerini okumak için (qty[3]=2 gibi iç içe alanlar için extended: true)
app.use(express.urlencoded({ extended: true }));

// Ara katmanlar (middleware) - sıra önemlidir
app.use(baseLocals); // görünümler için yardımcı fonksiyonlar
app.use(sessionConfig.middleware); // oturum
app.use(flash); // tek seferlik mesajlar
app.use(attachCsrfToken); // CSRF token üret
app.use(verifyCsrf); // POST isteklerinde CSRF token kontrol et
app.use(loadUser); // giriş yapan kullanıcıyı yükle
app.use(counters); // ziyaretçi sayacı ve online kullanıcılar
app.use(navLocals); // menüdeki kategoriler

// Yönlendiriciler (routes)
app.use("/", require("./routes/auth"));
app.use("/admin", require("./routes/admin"));
app.use("/", require("./routes/site"));

// 404
app.use((req, res) => {
  res.status(404).render("error", {
    title: "Sayfa bulunamadı",
    code: 404,
    message: "Aradığınız sayfa bulunamadı veya kaldırılmış olabilir.",
  });
});

// Hata yakalayıcı
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err); // yanıt zaten gönderildiyse Express'in varsayılan işleyicisine bırak
  const isUpload = err.code === "LIMIT_FILE_SIZE" || err.userMessage;
  if (isUpload) {
    req.flash("danger", err.code === "LIMIT_FILE_SIZE" ? "Resim en fazla 5 MB olabilir." : err.userMessage);
    return res.redirect(req.get("Referrer") || "/admin");
  }
  console.error(err);
  res.status(500).render("error", {
    title: "Bir hata oluştu",
    code: 500,
    message: "Beklenmeyen bir hata oluştu. Lütfen daha sonra tekrar deneyin.",
  });
});

// Basit şema güncellemesi: sonradan eklenen sütunlar mevcut veritabanında yoksa eklenir
// (sequelize.sync() var olan tablolara yeni sütun eklemez).
async function migrate() {
  const qi = sequelize.getQueryInterface();
  const ticketCols = await qi.describeTable("Tickets");
  if (!ticketCols.checkedInAt) {
    await qi.addColumn("Tickets", "checkedInAt", { type: require("sequelize").DataTypes.DATE, allowNull: true });
    console.log("Veritabanı güncellendi: Tickets.checkedInAt eklendi");
  }
}

(async () => {
  await require("./config/db").ensureDatabase();
  await sequelize.sync();
  await migrate();
  await sessionConfig.store.sync();
  await Counter.findOrCreate({ where: { name: "visitors" }, defaults: { value: 0 } });
  app.listen(PORT, () => console.log(`BiletHane çalışıyor: http://localhost:${PORT}`));
})();
