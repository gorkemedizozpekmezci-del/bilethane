// Giriş, kayıt ve çıkış işlemleri
const bcrypt = require("bcryptjs");
const { User } = require("../model");
const { forget } = require("../middleware/counters");
const {
  loginBlocked, recordFailure, clearFailures, registerBlocked, recordRegistration,
} = require("../middleware/security");

// Yalnızca site içi adreslere yönlendir (açık yönlendirme açığını önler)
function safeNext(url) {
  return typeof url === "string" && url.startsWith("/") && !url.startsWith("//") ? url : null;
}

// Oturum sabitleme (session fixation) saldırısına karşı girişte yeni oturum açılır.
function startSession(req, user) {
  return new Promise((resolve, reject) => {
    const returnTo = req.session.returnTo;
    const oldId = req.sessionID;
    req.session.regenerate((err) => {
      if (err) return reject(err);
      forget(oldId);
      req.session.userId = user.id;
      req.session.counted = true; // aynı ziyaretçiyi tekrar sayma
      resolve(returnTo);
    });
  });
}

exports.loginForm = (req, res) => {
  const next = safeNext(req.query.next);
  if (next) req.session.returnTo = next;
  res.render("auth/login", { title: "Giriş Yap", email: "", error: null });
};

exports.login = async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase().slice(0, 120);
  const password = String(req.body.password || "").slice(0, 200);
  // Kaba kuvvet koruması: çok fazla hatalı denemeden sonra geçici engel
  const wait = loginBlocked(req.ip, email);
  if (wait) {
    return res.status(429).render("auth/login", {
      title: "Giriş Yap", email,
      error: `Çok fazla hatalı giriş denemesi yapıldı. Güvenliğiniz için lütfen ${wait} dakika sonra tekrar deneyin.`,
    });
  }
  const user = await User.findOne({ where: { email } });
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    recordFailure(req.ip, email);
    return res.status(401).render("auth/login", { title: "Giriş Yap", email, error: "E-posta veya şifre hatalı." });
  }
  clearFailures(req.ip, email);
  const returnTo = await startSession(req, user);
  req.flash("success", `Hoş geldiniz, ${user.name}!`);
  res.redirect(safeNext(returnTo) || (user.role === "admin" ? "/admin" : "/"));
};

exports.registerForm = (req, res) => {
  res.render("auth/register", { title: "Üye Ol", values: {}, errors: [] });
};

exports.register = async (req, res) => {
  if (registerBlocked(req.ip)) {
    return res.status(429).render("auth/register", { title: "Üye Ol", values: {}, errors: ["Bu bağlantıdan çok fazla kayıt yapıldı. Lütfen daha sonra tekrar deneyin."] });
  }
  const values = {
    name: String(req.body.name || "").trim(),
    email: String(req.body.email || "").trim().toLowerCase(),
  };
  const password = String(req.body.password || "");
  const password2 = String(req.body.password2 || "");
  const errors = [];
  if (values.name.length < 2 || values.name.length > 80) errors.push("Ad soyad 2 ile 80 karakter arasında olmalıdır.");
  if (values.email.length > 120) errors.push("E-posta adresi çok uzun.");
  if (password.length > 200) errors.push("Şifre çok uzun.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) errors.push("Geçerli bir e-posta adresi girin.");
  if (password.length < 6) errors.push("Şifre en az 6 karakter olmalıdır.");
  if (password !== password2) errors.push("Şifreler eşleşmiyor.");
  if (!errors.length && (await User.findOne({ where: { email: values.email } }))) {
    errors.push("Bu e-posta adresiyle zaten bir hesap var.");
  }
  if (errors.length) return res.status(422).render("auth/register", { title: "Üye Ol", values, errors });

  const user = await User.create({ ...values, passwordHash: await bcrypt.hash(password, 10), role: "user" });
  recordRegistration(req.ip);
  const returnTo = await startSession(req, user);
  req.flash("success", "Üyeliğiniz oluşturuldu! Artık bilet satın alabilir ve kupon kullanabilirsiniz.");
  res.redirect(safeNext(returnTo) || "/");
};

exports.logout = (req, res, next) => {
  const oldId = req.sessionID;
  req.session.regenerate((err) => {
    if (err) return next(err);
    forget(oldId);
    req.session.counted = true;
    req.flash("info", "Çıkış yaptınız.");
    res.redirect("/");
  });
};
