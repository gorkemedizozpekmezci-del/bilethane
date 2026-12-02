// Veritabanı bağlantısı (Sequelize)
// Varsayılan: MySQL (XAMPP ile gelen MySQL: kullanıcı "root", şifre boş, port 3306).
// Ayarları değiştirmek için aşağıdaki MYSQL bloğunu düzenleyin veya ortam değişkenlerini kullanın:
//   DB_HOST, DB_PORT, DB_USER, DB_PASS, DB_NAME
// MySQL kurulu olmayan bir bilgisayarda denemek için SQLite kullanılabilir:
//   PowerShell:  $env:DB_DIALECT = "sqlite"; npm.cmd run dev
const { Sequelize } = require("sequelize");
const path = require("path");
const fs = require("fs");

const DIALECT = process.env.DB_DIALECT || "mysql";

const MYSQL = {
  host: process.env.DB_HOST || "localhost",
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
  const dataDir = path.join(__dirname, "..", "data");
  fs.mkdirSync(dataDir, { recursive: true });
  sequelize = new Sequelize({
    dialect: "sqlite",
    storage: path.join(dataDir, "bilethane.sqlite"),
    logging: false,
  });
}

// MySQL'de "bilethane" veritabanı yoksa oluşturur (Sequelize veritabanının kendisini oluşturmaz).
async function ensureDatabase() {
  if (DIALECT !== "mysql") return;
  const mysql = require("mysql2/promise");
  let conn;
  try {
    conn = await mysql.createConnection({ host: MYSQL.host, port: MYSQL.port, user: MYSQL.user, password: MYSQL.password });
  } catch (err) {
    console.error(`\nMySQL'e bağlanılamadı (${MYSQL.host}:${MYSQL.port}). XAMPP Control Panel'den MySQL'i "Start" ile başlattığınızdan emin olun.`);
    console.error(`Hata: ${err.code || err.message}\n`);
    process.exit(1);
  }
  await conn.query(`CREATE DATABASE IF NOT EXISTS \`${MYSQL.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_turkish_ci`);
  await conn.end();
}

module.exports = sequelize;
module.exports.ensureDatabase = ensureDatabase;
module.exports.DIALECT = DIALECT;
