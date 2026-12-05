// Yönetim paneli yönlendirmeleri. Hepsi yalnızca admin rolüne açıktır.
const router = require("express").Router();
const admin = require("../controller/admin");
const { requireRole } = require("../middleware/auth");
const { upload } = require("../middleware/upload");

router.use(requireRole("admin"));

router.get("/", admin.dashboard);

// Etkinlikler ve bilet türleri
router.get("/etkinlikler", admin.events);
router.get("/etkinlikler/yeni", admin.newEvent);
router.post("/etkinlikler", upload.single("image"), admin.createEvent);
router.get("/etkinlikler/:id/duzenle", admin.editEvent);
router.post("/etkinlikler/:id", upload.single("image"), admin.updateEvent);
router.post("/etkinlikler/:id/sil", admin.deleteEvent);
router.post("/etkinlikler/:id/bilet-turleri", admin.createTicketType);
router.post("/bilet-turleri/:id", admin.updateTicketType);
router.post("/bilet-turleri/:id/sil", admin.deleteTicketType);

// Kategoriler
router.get("/kategoriler", admin.categories);
router.post("/kategoriler", admin.createCategory);
router.post("/kategoriler/:id", admin.updateCategory);
router.post("/kategoriler/:id/sil", admin.deleteCategory);

// Kuponlar
router.get("/kuponlar", admin.coupons);
router.get("/kuponlar/yeni", admin.newCoupon);
router.post("/kuponlar", admin.createCoupon);
router.get("/kuponlar/:id/duzenle", admin.editCoupon);
router.post("/kuponlar/:id", admin.updateCoupon);
router.post("/kuponlar/:id/sil", admin.deleteCoupon);

// Duyuru / Haber
router.get("/haberler", admin.news);
router.get("/haberler/yeni", admin.newNews);
router.post("/haberler", upload.single("image"), admin.createNews);
router.get("/haberler/:id/duzenle", admin.editNews);
router.post("/haberler/:id", upload.single("image"), admin.updateNews);
router.post("/haberler/:id/sil", admin.deleteNews);

// Galeri
router.get("/galeri", admin.gallery);
router.post("/galeri", upload.single("image"), admin.uploadImage);
router.post("/galeri/:id/sil", admin.deleteImage);

// Soru-Cevap
router.get("/sorular", admin.questions);
router.post("/sorular/:id/cevapla", admin.answerQuestion);
router.post("/sorular/:id/sil", admin.deleteQuestion);

// Kapıda bilet kontrolü
router.get("/bilet-kontrol", admin.ticketCheck);
router.post("/bilet-kontrol/:code/giris", admin.checkIn);
router.post("/bilet-kontrol/:code/geri-al", admin.undoCheckIn);

// Değerlendirmeler (silme işlemi site tarafındaki /degerlendirme/:id/sil ile yapılır)
router.get("/degerlendirmeler", admin.reviews);

// Kullanıcılar ve siparişler
router.get("/kullanicilar", admin.users);
router.post("/kullanicilar/:id/rol", admin.changeRole);
router.get("/siparisler", admin.orders);
router.get("/siparisler.csv", admin.ordersCsv);

// Bülten aboneleri
router.get("/bulten", admin.subscribers);
router.get("/bulten.csv", admin.subscribersCsv);
router.post("/bulten/:id/sil", admin.deleteSubscriber);

module.exports = router;
