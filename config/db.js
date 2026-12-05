// Veritabanı bağlantısı (Sequelize)
// Varsayılan: MySQL. Bağlantı bilgileri proje klasöründeki .env dosyasından okunur (bkz. .env.example):
//   DB_HOST, DB_PORT, DB_USER, DB_PASS, DB_NAME
// .env dosyası git'e yüklenmez; şifreler kodun içinde tutulmaz.
// MySQL kurulu olmayan bir bilgisayarda denemek için SQLite kullanılabilir:
//   PowerShell:  $env:DB_DIALECT = "sqlite"; npm.cmd run seed; npm.cmd run dev
const { Sequelize } = require("sequelize");
const path = require("path");
const fs = require("fs");

// .env dosyasını yükle (Node.js'in kendi özelliği; ek paket gerekmez). Ortamda zaten tanımlı değerler korunur.
try {
  process.loadEnvFile(path.join(__dirname, "..", ".env"));
} catch {
  /* .env yoksa varsayılanlar kullanılır */
}

const DIALECT = process.env.DB_DIALECT || "mysql";

const MYSQL = {
  host: process.env.DB_HOST || "127.0.0.1",
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASS || "",
  database: process.env.DB_NAME || "bilethane",
};

let sequelize;

if (DIALECT === "mysql") {
  sequelize = new Sequelize(MYSQL.database, MYSQL.user, MYSQL.password, {
    host: MYSQL.host,
    port: MYSQL.port,
    dialect: "mysql",
    logging: false,
    timezone: "+03:00",
    define: { charset: "utf8mb4", collate: "utf8mb4_turkish_ci" },
  });
} else {
  const storage = process.env.DB_STORAGE || path.join(__dirname, "..", "data", "bilethane.sqlite");
  fs.mkdirSync(path.dirname(storage), { recursive: true });
  sequelize = new Sequelize({ dialect: "sqlite", storage, logging: false });
  // Aynı dosyaya birden çok işlem eriştiğinde (ör. testler) kilit hatası yerine kısa süre beklensin
  sequelize.addHook("afterConnect", (connection) => new Promise((resolve) => {
    connection.run("PRAGMA busy_timeout = 10000", () => connection.run("PRAGMA journal_mode = WAL", () => resolve()));
  }));
}

// MySQL'de veritabanı yoksa oluşturur (Sequelize veritabanının kendisini oluşturmaz).
async function ensureDatabase() {
  if (DIALECT !== "mysql") return;
  const mysql = require("mysql2/promise");
  let conn;
  try {
    conn = await mysql.createConnection({ host: MYSQL.host, port: MYSQL.port, user: MYSQL.user, password: MYSQL.password });
  } catch (err) {
    console.error(`\nMySQL'e bağlanılamadı (${MYSQL.host}:${MYSQL.port}, kullanıcı: ${MYSQL.user}).`);
    console.error('XAMPP Control Panel\'den MySQL\'i "Start" ile başlattığınızdan ve .env dosyasındaki bilgilerin doğru olduğundan emin olun.');
    console.error(`Hata: ${err.code || err.message}\n`);
    process.exit(1);
  }
  await conn.query(`CREATE DATABASE IF NOT EXISTS \`${MYSQL.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_turkish_ci`);
  await conn.end();
}

module.exports = sequelize;
module.exports.ensureDatabase = ensureDatabase;
module.exports.DIALECT = DIALECT;
