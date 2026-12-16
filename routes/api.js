// JSON API yönlendirmeleri: /api/...
const router = require("express").Router();
const api = require("../controller/api");

router.get("/", api.index);
router.get("/kategoriler", api.categories);
router.get("/etkinlikler", api.events);
router.get("/etkinlikler/:slug", api.eventDetail);
router.get("/etkinlikler/:slug/koltuklar/:typeId", api.seatMap);
router.get("/etkinlikler/:slug/hava", api.weather);
router.get("/etkinlikler/:slug/izleyenler", api.viewers);
router.get("/bildirimler", api.requireLogin, api.notifications);
router.post("/favoriler/:eventId", api.requireMember, api.toggleFavorite);

// Tanımsız API adresleri
router.use((req, res) => res.status(404).json({ error: "API adresi bulunamadı." }));

module.exports = router;
