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
require("./helpers/dev-inspector").install(app); // geliştirmede Alt + tıklama ile öğenin kodunu VS Code'da açar
app.disable("x-powered-by");
// Site bir ters vekil sunucunun (proxy) arkasında yayınlanırsa gerçek ziyaretçi IP'si için TRUST_PROXY ayarlanır
if (process.env.TRUST_PROXY) app.set("trust proxy", Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);
app.use(require("./middleware/security").securityHeaders); // güvenlik başlıkları

// Statik dosyalar (CSS, JS, resimler ve node_modules içindeki Bootstrap vb.)
app.use("/static", express.static(path.join(__dirname, "public")));
app.use("/vendor/bootstrap", express.static(path.join(__dirname, "node_modules/bootstrap/dist")));
app.use("/vendor/bootstrap-icons", express.static(path.join(__dirname, "node_modules/bootstrap-icons/font")));
app.use("/vendor/chart.js", express.static(path.join(__dirname, "node_modules/chart.js/dist")));
app.use("/vendor/jsqr", express.static(path.join(__dirname, "node_modules/jsqr/dist"))); // kapıda QR okuma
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
app.use("/api", require("./routes/api")); // JSON API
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
  if (req.originalUrl.startsWith("/api")) {
    console.error(err);
    return res.status(500).json({ error: "Sunucu hatası." });
  }
  // Dosya yükleme hataları (multer): kullanıcıya anlaşılır mesaj gösterilir
  const UPLOAD_MESSAGES = {
    LIMIT_FILE_SIZE: "Resim en fazla 5 MB olabilir.",
    LIMIT_FILE_COUNT: "Aynı anda en fazla 10 resim yükleyebilirsiniz.",
    LIMIT_UNEXPECTED_FILE: "Aynı anda en fazla 10 resim yükleyebilirsiniz.",
  };
  const uploadMessage = UPLOAD_MESSAGES[err.code] || err.userMessage;
  if (uploadMessage) {
    req.flash("danger", uploadMessage);
    return res.redirect(req.get("Referrer") || "/admin");
  }
  console.error(err);
  res.status(500).render("error", {
    title: "Bir hata oluştu",
    code: 500,
    message: "Beklenmeyen bir hata oluştu. Lütfen daha sonra tekrar deneyin.",
  });
});

// Basit şema güncellemesi: modellere sonradan eklenen sütunlar mevcut tablolarda yoksa eklenir
// (sequelize.sync() yeni tabloları oluşturur ama var olan tablolara sütun eklemez). Veriler korunur.
async function migrate() {
  const qi = sequelize.getQueryInterface();
  for (const model of Object.values(sequelize.models)) {
    const table = model.getTableName();
    let columns;
    try {
      columns = await qi.describeTable(table);
    } catch {
      continue; // tablo yoksa sync() oluşturur
    }
    const existing = new Set(Object.keys(columns).map((c) => c.toLowerCase()));
    for (const attr of Object.values(model.rawAttributes)) {
      // ENUM listesine yeni değer eklendiyse (ör. role: "editor") sütun tanımını güncelle (MySQL)
      const col = Object.entries(columns).find(([name]) => name.toLowerCase() === attr.field.toLowerCase());
      if (col && attr.type.key === "ENUM" && sequelize.getDialect() === "mysql") {
        const missing = attr.type.values.filter((v) => !String(col[1].type).includes(`'${v}'`));
        if (missing.length) {
          await qi.changeColumn(table, attr.field, { type: attr.type, allowNull: attr.allowNull !== false, defaultValue: attr.defaultValue });
          console.log(`Veritabanı güncellendi: ${table}.${attr.field} değerlerine ${missing.join(", ")} eklendi`);
        }
      }
      if (existing.has(attr.field.toLowerCase())) continue;
      await qi.addColumn(table, attr.field, {
        type: attr.type,
        allowNull: attr.allowNull !== false || attr.defaultValue === undefined,
        defaultValue: attr.defaultValue,
      });
      console.log(`Veritabanı güncellendi: ${table}.${attr.field} eklendi`);
    }
  }
}

(async () => {
  await require("./config/db").ensureDatabase();
  await sequelize.sync();
  await migrate();
  require("./helpers/jobs").start(); // bildirim, hatırlatma ve bekleme listesi işleri
  await sessionConfig.store.sync();
  await Counter.findOrCreate({ where: { name: "visitors" }, defaults: { value: 0 } });
  app.listen(PORT, () => console.log(`BiletHane çalışıyor: http://localhost:${PORT}`));
})();
