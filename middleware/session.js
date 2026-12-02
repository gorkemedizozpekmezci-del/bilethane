// Oturum (session) ayarları. Oturumlar veritabanında saklanır, sunucu yeniden başlasa da kullanıcılar çıkış yapmaz.
const session = require("express-session");
const SequelizeStore = require("connect-session-sequelize")(session.Store);
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const sequelize = require("../config/db");

// Oturum gizli anahtarı: ilk çalıştırmada rastgele üretilir ve data/.session-secret dosyasında saklanır.
function getSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const file = path.join(__dirname, "..", "data", ".session-secret");
  if (fs.existsSync(file)) return fs.readFileSync(file, "utf8").trim();
  const secret = crypto.randomBytes(32).toString("hex");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, secret);
  return secret;
}

const store = new SequelizeStore({ db: sequelize, tableName: "Sessions" });

const middleware = session({
  name: "bilethane.sid",
  secret: getSecret(),
  store,
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", maxAge: 7 * 24 * 60 * 60 * 1000 },
});

module.exports = { middleware, store };
