// Site içi bildirim oluşturma yardımcısı
const { Notification } = require("../model");

// notify(userId, { type, title, body, link }, transaction?)
function notify(userId, { type = "info", title, body = "", link = null }, transaction) {
  return Notification.create({ userId, type, title: String(title).slice(0, 150), body: String(body).slice(0, 500), link }, { transaction });
}

module.exports = { notify };
