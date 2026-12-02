// Kimlik doğrulama ve yetkilendirme
const { User } = require("../model");

// Oturumdaki kullanıcıyı her istekte veritabanından yükler (rol değişiklikleri anında geçerli olur).
async function loadUser(req, res, next) {
  req.user = null;
  res.locals.currentUser = null;
  if (req.session.userId) {
    const user = await User.findByPk(req.session.userId, { attributes: { exclude: ["passwordHash"] } });
    if (user) {
      req.user = user;
      res.locals.currentUser = user;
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
