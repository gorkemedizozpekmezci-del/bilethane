// Tek seferlik bildirim mesajları (flash). Yönlendirmeden (redirect) sonraki sayfada bir kez gösterilir.
// Kullanım: req.flash("success", "Kayıt başarılı");  türler: success | danger | warning | info
module.exports = (req, res, next) => {
  res.locals.flash = req.session.flash || [];
  delete req.session.flash;
  req.flash = (type, msg) => {
    if (!req.session.flash) req.session.flash = [];
    req.session.flash.push({ type, msg });
  };
  next();
};
