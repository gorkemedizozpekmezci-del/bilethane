// Giriş, kayıt ve çıkış işlemleri
const bcrypt = require("bcryptjs");
const { User } = require("../model");
const { forget } = require("../middleware/counters");
const { isStaff } = require("../helpers/format");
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
  if (user.bannedAt) {
    return res.status(403).render("auth/login", {
      title: "Giriş Yap", email,
      error: `Hesabınız yönetici tarafından engellendi.${user.banReason ? ` Sebep: ${user.banReason}` : ""} Bir hata olduğunu düşünüyorsanız bizimle iletişime geçin.`,
    });
  }
  const returnTo = await startSession(req, user);
  req.flash("success", `Hoş geldiniz, ${user.name}!`);
  res.redirect(safeNext(returnTo) || (isStaff(user) ? "/admin" : "/"));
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
    req.flash("info", "Çıkış yaptınız.");
    res.redirect("/");
  });
};

// ======================= ŞİFREMİ UNUTTUM =======================
// Güvenlik: bağlantı 1 saat geçerli ve tek kullanımlık; veritabanında token'ın yalnızca SHA-256 özeti saklanır;
// yanıt, e-postanın kayıtlı olup olmadığını belli etmez; aynı IP'den saatte en fazla 5 istek.
const crypto = require("crypto");
const { Op } = require("sequelize");
const { PasswordReset, EmailOutbox } = require("../model");
const { resetBlocked, recordReset } = require("../middleware/security");

const RESET_TTL_MS = 60 * 60 * 1000;
const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");

function findValidReset(token) {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(String(token || ""))) return null;
  return PasswordReset.findOne({
    where: { tokenHash: sha256(token), usedAt: null, expiresAt: { [Op.gt]: new Date() } },
    include: [User],
  });
}

exports.forgotForm = (req, res) => {
  res.render("auth/forgot", { title: "Şifremi Unuttum", sent: false, email: "", error: null });
};

exports.forgot = async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase().slice(0, 120);
  if (resetBlocked(req.ip)) {
    return res.status(429).render("auth/forgot", { title: "Şifremi Unuttum", sent: false, email, error: "Çok fazla istek yapıldı. Lütfen bir saat sonra tekrar deneyin." });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(422).render("auth/forgot", { title: "Şifremi Unuttum", sent: false, email, error: "Geçerli bir e-posta adresi girin." });
  }
  recordReset(req.ip);
  const user = await User.findOne({ where: { email } });
  if (user && !user.bannedAt) {
    const token = crypto.randomBytes(32).toString("base64url");
    await PasswordReset.update({ usedAt: new Date() }, { where: { userId: user.id, usedAt: null } }); // eski bağlantılar geçersiz
    await PasswordReset.create({ userId: user.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + RESET_TTL_MS) });
    const link = `${req.protocol}://${req.get("host")}/sifre-sifirla/${token}`;
    await EmailOutbox.create({
      to: user.email,
      subject: "BiletHane şifre sıfırlama",
      body: `Merhaba ${user.name},\n\nŞifrenizi sıfırlamak için aşağıdaki bağlantıyı açın. Bağlantı 1 saat geçerlidir ve yalnızca bir kez kullanılabilir.\n\n${link}\n\nBu isteği siz yapmadıysanız bu e-postayı yok sayabilirsiniz; şifreniz değişmez.`,
    });
  }
  // Hesap olsun olmasın aynı yanıt (kayıtlı e-postalar bu sayfa üzerinden öğrenilemesin)
  res.render("auth/forgot", { title: "Şifremi Unuttum", sent: true, email, error: null });
};

exports.resetForm = async (req, res) => {
  const reset = await findValidReset(req.params.token);
  res.status(reset ? 200 : 410).render("auth/reset", { title: "Yeni Şifre Belirle", valid: Boolean(reset), token: req.params.token, errors: [] });
};

exports.reset = async (req, res) => {
  const reset = await findValidReset(req.params.token);
  if (!reset) return res.status(410).render("auth/reset", { title: "Yeni Şifre Belirle", valid: false, token: "", errors: [] });
  const password = String(req.body.password || "");
  const password2 = String(req.body.password2 || "");
  const errors = [];
  if (password.length < 6 || password.length > 200) errors.push("Şifre en az 6 karakter olmalıdır.");
  if (password !== password2) errors.push("Şifreler eşleşmiyor.");
  if (errors.length) return res.status(422).render("auth/reset", { title: "Yeni Şifre Belirle", valid: true, token: req.params.token, errors });

  await reset.User.update({ passwordHash: await bcrypt.hash(password, 10) });
  await PasswordReset.update({ usedAt: new Date() }, { where: { userId: reset.userId, usedAt: null } });
  clearFailures(req.ip, reset.User.email);
  req.flash("success", "Şifreniz değiştirildi. Yeni şifrenizle giriş yapabilirsiniz.");
  res.redirect("/giris");
};
