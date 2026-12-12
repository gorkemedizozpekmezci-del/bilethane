// Kimlik doğrulama ve yetkilendirme
const { User, Favorite, Notification } = require("../model");

// Oturumdaki kullanıcıyı her istekte veritabanından yükler (rol değişiklikleri anında geçerli olur).
// Ayrıca menü için okunmamış bildirim sayısını ve kartlardaki kalp ikonları için favori etkinlikleri yükler.
async function loadUser(req, res, next) {
  req.user = null;
  res.locals.currentUser = null;
  res.locals.favoriteIds = [];
  res.locals.unreadCount = 0;
  if (req.session.userId) {
    const user = await User.findByPk(req.session.userId, { attributes: { exclude: ["passwordHash"] } });
    if (user && user.bannedAt) {
      // Engellenen kullanıcı açık oturumundan hemen düşer
      delete req.session.userId;
      req.flash("danger", `Hesabınız yönetici tarafından engellendi.${user.banReason ? ` Sebep: ${user.banReason}` : ""}`);
    } else if (user) {
      req.user = user;
      res.locals.currentUser = user;
      const [favs, unread] = await Promise.all([
        Favorite.findAll({ where: { userId: user.id }, attributes: ["eventId"], raw: true }),
        Notification.count({ where: { userId: user.id, readAt: null } }),
      ]);
      res.locals.favoriteIds = favs.map((f) => f.eventId);
      res.locals.unreadCount = unread;
    } else {
      delete req.session.userId;
    }
  }
  next();
}

// Giriş yapmış olmayı zorunlu kılar (misafirler yönlendirilir).
function requireLogin(req, res, next) {
  if (req.user) return next();
  if (req.method === "GET") req.session.returnTo = req.originalUrl;
  req.flash("warning", "Bu işlem için giriş yapmanız gerekiyor.");
  res.redirect("/giris");
}

// Sadece belirtilen rollerin erişimine izin verir.
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return requireLogin(req, res, next);
    if (roles.includes(req.user.role)) return next();
    res.status(403).render("error", {
      title: "Yetkisiz erişim",
      code: 403,
      message: "Bu sayfayı görüntüleme yetkiniz yok.",
    });
  };
}

// Giriş yapmış kullanıcılar giriş/kayıt sayfalarını görmesin.
function guestOnly(req, res, next) {
  if (req.user) return res.redirect("/");
  next();
}

module.exports = { loadUser, requireLogin, requireRole, guestOnly };
