// Tüm görünümlerde (EJS) kullanılabilecek ortak değişkenler ve yardımcı fonksiyonlar
const { Category } = require("../model");
const format = require("../helpers/format");
const sale = require("../helpers/sale");

// En başta çalışır: hata sayfaları bile bu yardımcılara erişebilsin.
function baseLocals(req, res, next) {
  Object.assign(res.locals, format, {
    eventPhase: sale.eventPhase,
    minPrice: sale.minPrice,
    earlyLeft: sale.earlyLeft,
    currentPrice: sale.currentPrice,
    capacityInfo: sale.capacityInfo,
    PER_EVENT_LIMIT: sale.PER_EVENT_LIMIT,
    VIP_PRICE: sale.VIP_PRICE,
    currentPath: req.path,
    currentUser: null,
    csrfToken: "",
    flash: [],
    title: "",
  });
  next();
}

// Menüdeki kategoriler (yönetim paneli hariç)
async function navLocals(req, res, next) {
  if (!req.path.startsWith("/admin")) {
    res.locals.navCategories = await Category.findAll({ order: [["sortOrder", "ASC"], ["name", "ASC"]] });
  }
  next();
}

module.exports = { baseLocals, navLocals };
