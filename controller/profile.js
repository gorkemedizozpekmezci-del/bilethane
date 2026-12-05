// Profil sayfası: bilgileri görüntüleme, ad/e-posta ve şifre değiştirme (tüm giriş yapmış kullanıcılar)
const bcrypt = require("bcryptjs");
const { Op } = require("sequelize");
const { User, Order, Ticket, Question } = require("../model");
const sale = require("../helpers/sale");

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function renderProfile(req, res, { infoErrors = [], passwordErrors = [], values = null, status = 200 } = {}) {
  const [orderCount, ticketCount, spent, questionCount] = await Promise.all([
    Order.count({ where: { userId: req.user.id, status: "paid" } }),
    Ticket.count({ where: { status: "valid" }, include: [{ model: Order, where: { userId: req.user.id }, attributes: [] }] }),
    Order.sum("total", { where: { userId: req.user.id, status: "paid" } }),
    Question.count({ where: { userId: req.user.id } }),
  ]);
  res.status(status).render("site/profile", {
    title: "Profilim",
    values: values || { name: req.user.name, email: req.user.email },
    infoErrors,
    passwordErrors,
    stats: { orderCount, ticketCount, spent: spent || 0, questionCount },
    POINT_EVERY_TL: sale.POINT_EVERY_TL,
    AUTO_VIP_SPEND: sale.AUTO_VIP_SPEND,
  });
}

exports.show = (req, res) => renderProfile(req, res);

// Ad ve e-posta güncelleme. E-posta değişiyorsa mevcut şifre istenir.
exports.updateInfo = async (req, res) => {
  const values = {
    name: String(req.body.name || "").trim().slice(0, 80),
    email: String(req.body.email || "").trim().toLowerCase().slice(0, 120),
  };
  const currentPassword = String(req.body.currentPassword || "");
  const user = await User.findByPk(req.user.id);
  const emailChanged = values.email !== user.email;

  const errors = [];
  if (values.name.length < 2) errors.push("Ad soyad en az 2 karakter olmalıdır.");
  if (!EMAIL_RE.test(values.email)) errors.push("Geçerli bir e-posta adresi girin.");
  if (emailChanged && !errors.length) {
    if (await User.findOne({ where: { email: values.email, id: { [Op.ne]: user.id } } })) {
      errors.push("Bu e-posta adresi başka bir hesapta kullanılıyor.");
    } else if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
      errors.push("E-posta adresini değiştirmek için mevcut şifrenizi doğru girmelisiniz.");
    }
  }
  if (errors.length) return renderProfile(req, res, { infoErrors: errors, values, status: 422 });

  await user.update(values);
  req.flash("success", "Profil bilgileriniz güncellendi.");
  res.redirect("/profil");
};

// Şifre değiştirme: mevcut şifre doğrulanır.
exports.updatePassword = async (req, res) => {
  const currentPassword = String(req.body.currentPassword || "");
  const newPassword = String(req.body.newPassword || "");
  const newPassword2 = String(req.body.newPassword2 || "");
  const user = await User.findByPk(req.user.id);

  const errors = [];
  if (!(await bcrypt.compare(currentPassword, user.passwordHash))) errors.push("Mevcut şifreniz hatalı.");
  if (newPassword.length < 6) errors.push("Yeni şifre en az 6 karakter olmalıdır.");
  if (newPassword !== newPassword2) errors.push("Yeni şifreler eşleşmiyor.");
  if (!errors.length && (await bcrypt.compare(newPassword, user.passwordHash))) errors.push("Yeni şifre mevcut şifrenizle aynı olamaz.");
  if (errors.length) return renderProfile(req, res, { passwordErrors: errors, status: 422 });

  await user.update({ passwordHash: await bcrypt.hash(newPassword, 10) });
  req.flash("success", "Şifreniz değiştirildi.");
  res.redirect("/profil");
};
