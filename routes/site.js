const router = require("express").Router();
const site = require("../controller/site");
const order = require("../controller/order");
const profile = require("../controller/profile");
const { requireLogin, requireRole } = require("../middleware/auth");

// Herkese açık (misafirler dahil)
router.get("/", site.home);
router.get("/etkinlikler", site.events);
router.get("/kategori/:slug", site.events);
router.get("/etkinlik/:slug", site.eventDetail);
router.get("/haberler", site.newsList);
router.get("/haber/:slug", site.newsDetail);
router.get("/galeri", site.gallery);
router.get("/soru-cevap", site.qa);
router.get("/site-haritasi", site.sitemap);
router.get("/sitemap.xml", site.sitemapXml);
router.get("/vip", site.vipPage);

// Yalnızca üyeler (normal üye ve VIP)
const member = requireRole("user", "vip");
router.post("/soru", requireLogin, site.askQuestion);
router.post("/vip/satin-al", member, site.buyVip);
router.post("/sepet", member, order.addToCart);
router.get("/odeme", member, order.checkout);
router.post("/odeme/kupon", member, order.applyCoupon);
router.post("/odeme/kupon/kaldir", member, order.removeCoupon);
router.post("/odeme/iptal", member, order.cancelCart);
router.post("/odeme/onayla", member, order.confirm);
router.get("/profil", requireLogin, profile.show);
router.post("/profil", requireLogin, profile.updateInfo);
router.post("/profil/sifre", requireLogin, profile.updatePassword);
router.get("/biletlerim", requireLogin, order.myOrders);
router.get("/biletlerim/:code", requireLogin, order.orderDetail);
router.post("/biletlerim/:code/iptal", requireLogin, order.cancelOrder);

module.exports = router;
