// Tüm veritabanı modelleri ve aralarındaki ilişkiler
const { DataTypes } = require("sequelize");
const sequelize = require("../config/db");
const { slugHook } = require("../helpers/slug");

// Kullanıcı: role = user (normal üye) | vip | admin
// Misafir = giriş yapmamış ziyaretçi (veritabanında kaydı yoktur)
const User = sequelize.define("User", {
  name: { type: DataTypes.STRING(80), allowNull: false },
  email: { type: DataTypes.STRING(120), allowNull: false, unique: true, validate: { isEmail: true } },
  passwordHash: { type: DataTypes.STRING, allowNull: false },
  role: { type: DataTypes.ENUM("user", "vip", "admin"), allowNull: false, defaultValue: "user" },
  vipSince: { type: DataTypes.DATE },
});

// Etkinlik kategorisi: Konser, Maç, Talk Show ...
const Category = sequelize.define("Category", {
  name: { type: DataTypes.STRING(60), allowNull: false },
  slug: { type: DataTypes.STRING(80), allowNull: false, unique: true },
  icon: { type: DataTypes.STRING(40), allowNull: false, defaultValue: "ticket-perforated" }, // Bootstrap Icons adı
  color: { type: DataTypes.STRING(20), allowNull: false, defaultValue: "#7c3aed" },
  sortOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
});

// Etkinlik
// presaleStartsAt: VIP ön satış başlangıcı (boş olabilir)
// saleStartsAt: genel satış başlangıcı
const Event = sequelize.define("Event", {
  title: { type: DataTypes.STRING(150), allowNull: false },
  slug: { type: DataTypes.STRING(180), allowNull: false, unique: true },
  summary: { type: DataTypes.STRING(300), allowNull: false, defaultValue: "" },
  description: { type: DataTypes.TEXT, allowNull: false, defaultValue: "" },
  venue: { type: DataTypes.STRING(120), allowNull: false },
  city: { type: DataTypes.STRING(60), allowNull: false },
  startsAt: { type: DataTypes.DATE, allowNull: false },
  presaleStartsAt: { type: DataTypes.DATE },
  saleStartsAt: { type: DataTypes.DATE, allowNull: false },
  image: { type: DataTypes.STRING },
  featured: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  published: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
});

// Bilet türü: her etkinliğin kendi kontenjanlı bilet türleri vardır.
// vipOnly = true olan türleri yalnızca VIP üyeler satın alabilir (ör. 20.000 kişilik konserde 5.000 kişilik VIP alan).
const TicketType = sequelize.define("TicketType", {
  name: { type: DataTypes.STRING(80), allowNull: false },
  description: { type: DataTypes.STRING(200), allowNull: false, defaultValue: "" },
  price: { type: DataTypes.INTEGER, allowNull: false, validate: { min: 0 } },
  capacity: { type: DataTypes.INTEGER, allowNull: false, validate: { min: 1 } },
  sold: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  vipOnly: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  sortOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
});

// Kupon: yüzde veya sabit tutar indirim. Misafirler kupon kullanamaz.
const Coupon = sequelize.define("Coupon", {
  code: { type: DataTypes.STRING(40), allowNull: false, unique: true },
  description: { type: DataTypes.STRING(200), allowNull: false, defaultValue: "" },
  discountType: { type: DataTypes.ENUM("percent", "fixed"), allowNull: false, defaultValue: "percent" },
  value: { type: DataTypes.INTEGER, allowNull: false, validate: { min: 1 } },
  vipOnly: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  minTotal: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  usageLimit: { type: DataTypes.INTEGER }, // boş = sınırsız
  usedCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  expiresAt: { type: DataTypes.DATE },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
});

// Sipariş (ödeme simülasyonu ile oluşturulur)
const Order = sequelize.define("Order", {
  code: { type: DataTypes.STRING(20), allowNull: false, unique: true },
  subtotal: { type: DataTypes.INTEGER, allowNull: false },
  discount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  total: { type: DataTypes.INTEGER, allowNull: false },
  couponCode: { type: DataTypes.STRING(40) },
  status: { type: DataTypes.ENUM("paid", "cancelled"), allowNull: false, defaultValue: "paid" },
});

// Bilet: siparişteki her bir koltuk/giriş hakkı. QR kod bu koddan üretilir.
const Ticket = sequelize.define("Ticket", {
  code: { type: DataTypes.STRING(20), allowNull: false, unique: true },
  price: { type: DataTypes.INTEGER, allowNull: false },
  status: { type: DataTypes.ENUM("valid", "cancelled"), allowNull: false, defaultValue: "valid" },
  checkedInAt: { type: DataTypes.DATE }, // kapıda kontrol edilip giriş yapıldığı an (boşsa kullanılmamış)
});

// Duyuru / Haber
const News = sequelize.define("News", {
  title: { type: DataTypes.STRING(150), allowNull: false },
  slug: { type: DataTypes.STRING(180), allowNull: false, unique: true },
  summary: { type: DataTypes.STRING(300), allowNull: false, defaultValue: "" },
  body: { type: DataTypes.TEXT, allowNull: false, defaultValue: "" },
  image: { type: DataTypes.STRING },
  isAnnouncement: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  publishedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
}, { tableName: "News" });

// Resim galerisi
const GalleryImage = sequelize.define("GalleryImage", {
  title: { type: DataTypes.STRING(120), allowNull: false, defaultValue: "" },
  filename: { type: DataTypes.STRING, allowNull: false },
});

// Soru-Cevap: eventId boşsa genel soru
const Question = sequelize.define("Question", {
  body: { type: DataTypes.TEXT, allowNull: false },
  answer: { type: DataTypes.TEXT },
  answeredAt: { type: DataTypes.DATE },
});

// Ziyaretçi sayacı gibi sayaçlar
const Counter = sequelize.define("Counter", {
  name: { type: DataTypes.STRING(40), primaryKey: true },
  value: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
}, { timestamps: false });

// ---- İlişkiler ----
Category.hasMany(Event, { foreignKey: { name: "categoryId", allowNull: false }, onDelete: "RESTRICT" });
Event.belongsTo(Category, { foreignKey: { name: "categoryId", allowNull: false } });

Event.hasMany(TicketType, { foreignKey: { name: "eventId", allowNull: false }, onDelete: "CASCADE" });
TicketType.belongsTo(Event, { foreignKey: { name: "eventId", allowNull: false } });

User.hasMany(Order, { foreignKey: { name: "userId", allowNull: false } });
Order.belongsTo(User, { foreignKey: { name: "userId", allowNull: false } });
Event.hasMany(Order, { foreignKey: { name: "eventId", allowNull: false }, onDelete: "RESTRICT" });
Order.belongsTo(Event, { foreignKey: { name: "eventId", allowNull: false } });
Coupon.hasMany(Order, { foreignKey: "couponId", onDelete: "SET NULL" });
Order.belongsTo(Coupon, { foreignKey: "couponId" });

Order.hasMany(Ticket, { foreignKey: { name: "orderId", allowNull: false }, onDelete: "CASCADE" });
Ticket.belongsTo(Order, { foreignKey: { name: "orderId", allowNull: false } });
TicketType.hasMany(Ticket, { foreignKey: { name: "ticketTypeId", allowNull: false }, onDelete: "RESTRICT" });
Ticket.belongsTo(TicketType, { foreignKey: { name: "ticketTypeId", allowNull: false } });

Category.hasMany(Coupon, { foreignKey: "categoryId", onDelete: "RESTRICT" });
Coupon.belongsTo(Category, { foreignKey: "categoryId" });

Event.hasMany(News, { foreignKey: "eventId", onDelete: "SET NULL" });
News.belongsTo(Event, { foreignKey: "eventId" });

Event.hasMany(GalleryImage, { foreignKey: "eventId", onDelete: "SET NULL" });
GalleryImage.belongsTo(Event, { foreignKey: "eventId" });

Event.hasMany(Question, { foreignKey: "eventId", onDelete: "CASCADE" });
Question.belongsTo(Event, { foreignKey: "eventId" });
User.hasMany(Question, { foreignKey: { name: "userId", allowNull: false }, onDelete: "CASCADE" });
Question.belongsTo(User, { foreignKey: { name: "userId", allowNull: false } });

// ---- Slug hook'ları ----
slugHook(Category, "name");
slugHook(Event, "title");
slugHook(News, "title");

module.exports = {
  sequelize, User, Category, Event, TicketType, Coupon, Order, Ticket, News, GalleryImage, Question, Counter,
};
