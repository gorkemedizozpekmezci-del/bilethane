// Tüm veritabanı modelleri ve aralarındaki ilişkiler
const { DataTypes } = require("sequelize");
const sequelize = require("../config/db");
const { slugHook } = require("../helpers/slug");

// Kullanıcı: role = user (normal üye) | vip | editor (içerik editörü) | admin (yönetici)
// Misafir = giriş yapmamış ziyaretçi (veritabanında kaydı yoktur)
const User = sequelize.define("User", {
  name: { type: DataTypes.STRING(80), allowNull: false },
  email: { type: DataTypes.STRING(120), allowNull: false, unique: true, validate: { isEmail: true } },
  passwordHash: { type: DataTypes.STRING, allowNull: false },
  role: { type: DataTypes.ENUM("user", "vip", "editor", "admin"), allowNull: false, defaultValue: "user" },
  vipSince: { type: DataTypes.DATE },
  points: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 }, // sadakat puanı (1 puan = 1 ₺)
  bannedAt: { type: DataTypes.DATE },               // doluysa hesap engellenmiş (giriş yapamaz)
  banReason: { type: DataTypes.STRING(200) },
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
  latitude: { type: DataTypes.FLOAT },   // mekan haritası için enlem
  longitude: { type: DataTypes.FLOAT },  // mekan haritası için boylam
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
  // Numaralı koltuk düzeni: ikisi de doluysa bu bilet türü koltuk seçimiyle satılır (kapasite = sıra x koltuk)
  seatRows: { type: DataTypes.INTEGER },
  seatCols: { type: DataTypes.INTEGER },
  // Erken kuşak: bu türün ilk earlyQuota bileti earlyPrice'tan satılır, sonra fiyat normale döner
  earlyPrice: { type: DataTypes.INTEGER, validate: { min: 0 } },
  earlyQuota: { type: DataTypes.INTEGER, validate: { min: 1 } },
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
  groupDiscount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 }, // grup indirimi
  pointsUsed: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },    // harcanan sadakat puanı
  pointsEarned: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },  // kazanılan sadakat puanı
  remindedAt: { type: DataTypes.DATE }, // "etkinliğe 1 gün kaldı" bildirimi gönderildi mi
});

// Bilet: siparişteki her bir koltuk/giriş hakkı. QR kod bu koddan üretilir.
const Ticket = sequelize.define("Ticket", {
  code: { type: DataTypes.STRING(20), allowNull: false, unique: true },
  price: { type: DataTypes.INTEGER, allowNull: false },
  status: { type: DataTypes.ENUM("valid", "cancelled"), allowNull: false, defaultValue: "valid" },
  checkedInAt: { type: DataTypes.DATE }, // kapıda kontrol edilip giriş yapıldığı an (boşsa kullanılmamış)
  seatLabel: { type: DataTypes.STRING(10) }, // numaralı koltuk (ör. "C12")
  giftedAt: { type: DataTypes.DATE },        // hediye edildiği an (holderId ile birlikte)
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

// Ziyaretçi: aynı IP adresi 24 saatte bir kez sayılır.
// Kişisel veriyi korumak için IP'nin kendisi değil, tek yönlü özeti (SHA-256) saklanır.
const Visitor = sequelize.define("Visitor", {
  ipHash: { type: DataTypes.STRING(64), primaryKey: true },
  lastCountedAt: { type: DataTypes.DATE, allowNull: false }, // en son sayıldığı an
}, { timestamps: false });

// Günlük ziyaretçi sayısı (yönetim panelindeki grafik ve "bugün" sayısı için)
const VisitDay = sequelize.define("VisitDay", {
  day: { type: DataTypes.STRING(10), primaryKey: true }, // "2026-12-10"
  count: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
}, { timestamps: false });

// Şifre sıfırlama bağlantısı: token'ın kendisi değil SHA-256 özeti saklanır; 1 saat geçerli, tek kullanımlık
const PasswordReset = sequelize.define("PasswordReset", {
  tokenHash: { type: DataTypes.STRING(64), allowNull: false, unique: true },
  expiresAt: { type: DataTypes.DATE, allowNull: false },
  usedAt: { type: DataTypes.DATE },
});

// Giden e-postalar (simülasyon): gerçek e-posta gönderilmez, yönetim panelindeki "Giden E-postalar"da görünür
const EmailOutbox = sequelize.define("EmailOutbox", {
  to: { type: DataTypes.STRING(120), allowNull: false },
  subject: { type: DataTypes.STRING(200), allowNull: false },
  body: { type: DataTypes.TEXT, allowNull: false },
}, { tableName: "EmailOutbox" });

// Favori etkinlikler
const Favorite = sequelize.define("Favorite", {}, { indexes: [{ unique: true, fields: ["userId", "eventId"] }] });

// Etkinlik değerlendirmesi (yalnızca etkinliğe bileti olanlar, etkinlik bittikten sonra)
const Review = sequelize.define("Review", {
  rating: { type: DataTypes.INTEGER, allowNull: false, validate: { min: 1, max: 5 } },
  comment: { type: DataTypes.TEXT, allowNull: false, defaultValue: "" },
}, { indexes: [{ unique: true, fields: ["userId", "eventId"] }] });

// "Satış başlayınca haber ver" alarmı
const SaleAlert = sequelize.define("SaleAlert", {
  notifiedAt: { type: DataTypes.DATE },
}, { indexes: [{ unique: true, fields: ["userId", "eventId"] }] });

// Site içi bildirim
const Notification = sequelize.define("Notification", {
  type: { type: DataTypes.STRING(30), allowNull: false, defaultValue: "info" },
  title: { type: DataTypes.STRING(150), allowNull: false },
  body: { type: DataTypes.STRING(500), allowNull: false, defaultValue: "" },
  link: { type: DataTypes.STRING(255) },
  readAt: { type: DataTypes.DATE },
});

// Bülten aboneleri
const Subscriber = sequelize.define("Subscriber", {
  email: { type: DataTypes.STRING(120), allowNull: false, unique: true, validate: { isEmail: true } },
});

// Bekleme listesi: tükenen bilet türü için sıra. İptal olan bilet sıradakine 24 saatliğine ayrılır.
// waiting: sırada | offered: bilet ayrıldı | done: satın aldı | expired: süre doldu | cancelled: listeden çıktı
const WaitlistEntry = sequelize.define("WaitlistEntry", {
  status: { type: DataTypes.ENUM("waiting", "offered", "done", "expired", "cancelled"), allowNull: false, defaultValue: "waiting" },
  offeredAt: { type: DataTypes.DATE },
  expiresAt: { type: DataTypes.DATE },
});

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

// Hediye edilen bilet: holderId bileti kullanacak kişi (boşsa sipariş sahibi)
User.hasMany(Ticket, { as: "HeldTickets", foreignKey: "holderId", onDelete: "SET NULL" });
Ticket.belongsTo(User, { as: "Holder", foreignKey: "holderId" });

User.hasMany(Favorite, { foreignKey: { name: "userId", allowNull: false }, onDelete: "CASCADE" });
Favorite.belongsTo(User, { foreignKey: { name: "userId", allowNull: false } });
Event.hasMany(Favorite, { foreignKey: { name: "eventId", allowNull: false }, onDelete: "CASCADE" });
Favorite.belongsTo(Event, { foreignKey: { name: "eventId", allowNull: false } });

User.hasMany(Review, { foreignKey: { name: "userId", allowNull: false }, onDelete: "CASCADE" });
Review.belongsTo(User, { foreignKey: { name: "userId", allowNull: false } });
Event.hasMany(Review, { foreignKey: { name: "eventId", allowNull: false }, onDelete: "CASCADE" });
Review.belongsTo(Event, { foreignKey: { name: "eventId", allowNull: false } });

User.hasMany(SaleAlert, { foreignKey: { name: "userId", allowNull: false }, onDelete: "CASCADE" });
SaleAlert.belongsTo(User, { foreignKey: { name: "userId", allowNull: false } });
Event.hasMany(SaleAlert, { foreignKey: { name: "eventId", allowNull: false }, onDelete: "CASCADE" });
SaleAlert.belongsTo(Event, { foreignKey: { name: "eventId", allowNull: false } });

User.hasMany(Notification, { foreignKey: { name: "userId", allowNull: false }, onDelete: "CASCADE" });
Notification.belongsTo(User, { foreignKey: { name: "userId", allowNull: false } });

User.hasMany(WaitlistEntry, { foreignKey: { name: "userId", allowNull: false }, onDelete: "CASCADE" });
WaitlistEntry.belongsTo(User, { foreignKey: { name: "userId", allowNull: false } });
TicketType.hasMany(WaitlistEntry, { foreignKey: { name: "ticketTypeId", allowNull: false }, onDelete: "CASCADE" });
WaitlistEntry.belongsTo(TicketType, { foreignKey: { name: "ticketTypeId", allowNull: false } });

User.hasMany(PasswordReset, { foreignKey: { name: "userId", allowNull: false }, onDelete: "CASCADE" });
PasswordReset.belongsTo(User, { foreignKey: { name: "userId", allowNull: false } });

// ---- Slug hook'ları ----
slugHook(Category, "name");
slugHook(Event, "title");
slugHook(News, "title");

module.exports = {
  sequelize, User, Category, Event, TicketType, Coupon, Order, Ticket, News, GalleryImage, Question, Counter,
  Favorite, Review, SaleAlert, Notification, Subscriber, WaitlistEntry, Visitor, VisitDay, PasswordReset, EmailOutbox,
};
