const router = require("express").Router();
const site = require("../controller/site");
const order = require("../controller/order");
const profile = require("../controller/profile");
const social = require("../controller/member");
const { requireLogin, requireRole } = require("../middleware/auth");

// Herkese açık (misafirler dahil)
router.get("/", site.home);
router.get("/etkinlikler", site.events);
router.get("/kategori/:slug", site.events);
router.get("/takvim", site.calendar);
router.get("/etkinlik/:slug", site.eventDetail);
router.get("/haberler", site.newsList);
router.get("/haber/:slug", site.newsDetail);
router.get("/galeri", site.gallery);
router.get("/soru-cevap", site.qa);
router.get("/site-haritasi", site.sitemap);
router.get("/sitemap.xml", site.sitemapXml);
router.get("/robots.txt", site.robots);
router.get("/vip", site.vipPage);
router.post("/bulten", social.subscribe);

// Yalnızca üyeler (normal üye ve VIP)
const member = requireRole("user", "vip");
router.post("/soru", requireLogin, site.askQuestion);
router.post("/soru/:id/sil", requireLogin, site.deleteOwnQuestion);
router.post("/vip/satin-al", member, site.buyVip);
router.get("/etkinlik/:slug/koltuk/:typeId", member, order.seatPicker);
router.post("/sepet", member, order.addToCart);
router.get("/odeme", member, order.checkout);
router.post("/odeme/kupon", member, order.applyCoupon);
router.post("/odeme/kupon/kaldir", member, order.removeCoupon);
router.post("/odeme/puan", member, order.togglePoints);
router.post("/odeme/iptal", member, order.cancelCart);
router.post("/odeme/onayla", member, order.confirm);

router.post("/favori/:id", member, social.toggleFavorite);
router.get("/favorilerim", requireLogin, social.favorites);
router.post("/etkinlik/:slug/degerlendir", member, social.addReview);
router.post("/degerlendirme/:id/sil", requireLogin, social.deleteReview);
router.post("/satis-alarmi/:id", member, social.toggleSaleAlert);
router.post("/bekleme-listesi/:typeId", member, order.joinWaitlist);
router.post("/bekleme-listesi/:typeId/cik", member, order.leaveWaitlist);

router.get("/bildirimler", requireLogin, social.notifications);
router.post("/bildirimler/okundu", requireLogin, social.markAllRead);
router.get("/bildirimler/:id", requireLogin, social.openNotification);

router.get("/profil", requireLogin, profile.show);
router.post("/profil", requireLogin, profile.updateInfo);
router.post("/profil/sifre", requireLogin, profile.updatePassword);
router.get("/biletlerim", requireLogin, order.myOrders);
router.get("/biletlerim/:code", requireLogin, order.orderDetail);
router.get("/biletlerim/:code/pdf", requireLogin, order.orderPdf);
router.post("/biletlerim/:code/iptal", requireLogin, order.cancelOrder);
router.get("/bilet/:code", requireLogin, order.ticketDetail);
router.post("/bilet/:code/hediye", requireLogin, order.giftTicket);

module.exports = router;
