// Veritabanı bağlantısı (Sequelize)
// Varsayılan: SQLite (kurulum gerektirmez, veri data/bilethane.sqlite dosyasında tutulur).
// MySQL'e geçmek için aşağıdaki DIALECT değerini "mysql" yapın (veya DB_DIALECT=mysql ortam değişkenini verin)
// ve MYSQL ayarlarını kendi kurulumunuza göre düzenleyin.
const { Sequelize } = require("sequelize");
const path = require("path");
const fs = require("fs");

const DIALECT = process.env.DB_DIALECT || "sqlite";

const MYSQL = {
  database: process.env.DB_NAME || "bilethane",
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASS || "",
  host: process.env.DB_HOST || "localhost",
};

let sequelize;

if (DIALECT === "mysql") {
  sequelize = new Sequelize(MYSQL.database, MYSQL.user, MYSQL.password, {
    host: MYSQL.host,
    dialect: "mysql",
    logging: false,
    timezone: "+03:00",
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

module.exports = sequelize;
