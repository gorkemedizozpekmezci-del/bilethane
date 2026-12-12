// Yönetim paneli yönlendirmeleri
// Yetki seviyeleri:
//   admin  (Yönetici): her şey
//   editor (Editör)  : içerik yönetimi — duyurular, galeri, soru-cevap, değerlendirmeler, kapıda bilet kontrolü.
//                      Satış verilerini, etkinlik/fiyat/kuponları, siparişleri, kullanıcıları ve bülteni GÖREMEZ.
const router = require("express").Router();
const admin = require("../controller/admin");
const { requireRole } = require("../middleware/auth");
const { upload } = require("../middleware/upload");

const adminOnly = requireRole("admin");
router.use(requireRole("admin", "editor"));

// Genel bakış (satış verileri) yalnızca yöneticiye; editör içerik sayfasına yönlendirilir
router.get("/", (req, res, next) => (req.user.role === "editor" ? res.redirect("/admin/haberler") : next()), adminOnly, admin.dashboard);

// ---- Editör ve yönetici ----
// Duyuru / Haber
router.get("/haberler", admin.news);
router.get("/haberler/yeni", admin.newNews);
router.post("/haberler", upload.single("image"), admin.createNews);
router.get("/haberler/:id/duzenle", admin.editNews);
router.post("/haberler/:id", upload.single("image"), admin.updateNews);
router.post("/haberler/:id/sil", admin.deleteNews);

// Galeri (çoklu yükleme ve düzenleme)
router.get("/galeri", admin.gallery);
router.post("/galeri", upload.array("images", 10), admin.uploadImage);
router.post("/galeri/:id", admin.updateImage);
router.post("/galeri/:id/sil", admin.deleteImage);

// Soru-Cevap ve değerlendirmeler (silme işlemi site tarafındaki /degerlendirme/:id/sil ile yapılır)
router.get("/sorular", admin.questions);
router.post("/sorular/:id/cevapla", admin.answerQuestion);
router.post("/sorular/:id/sil", admin.deleteQuestion);
router.get("/degerlendirmeler", admin.reviews);

// Kapıda bilet kontrolü
router.get("/bilet-kontrol", admin.ticketCheck);
router.post("/bilet-kontrol/:code/giris", admin.checkIn);
router.post("/bilet-kontrol/:code/geri-al", admin.undoCheckIn);

// ---- Yalnızca yönetici ----
// Etkinlikler ve bilet türleri
router.get("/etkinlikler", adminOnly, admin.events);
router.get("/etkinlikler/yeni", adminOnly, admin.newEvent);
router.post("/etkinlikler", adminOnly, upload.single("image"), admin.createEvent);
router.get("/etkinlikler/:id/duzenle", adminOnly, admin.editEvent);
router.post("/etkinlikler/:id", adminOnly, upload.single("image"), admin.updateEvent);
router.post("/etkinlikler/:id/sil", adminOnly, admin.deleteEvent);
router.post("/etkinlikler/:id/bilet-turleri", adminOnly, admin.createTicketType);
router.post("/bilet-turleri/:id", adminOnly, admin.updateTicketType);
router.post("/bilet-turleri/:id/sil", adminOnly, admin.deleteTicketType);

// Kategoriler
router.get("/kategoriler", adminOnly, admin.categories);
router.post("/kategoriler", adminOnly, admin.createCategory);
router.post("/kategoriler/:id", adminOnly, admin.updateCategory);
router.post("/kategoriler/:id/sil", adminOnly, admin.deleteCategory);

// Kuponlar
router.get("/kuponlar", adminOnly, admin.coupons);
router.get("/kuponlar/yeni", adminOnly, admin.newCoupon);
router.post("/kuponlar", adminOnly, admin.createCoupon);
router.get("/kuponlar/:id/duzenle", adminOnly, admin.editCoupon);
router.post("/kuponlar/:id", adminOnly, admin.updateCoupon);
router.post("/kuponlar/:id/sil", adminOnly, admin.deleteCoupon);

// Kullanıcılar: rol değiştirme, engelleme
router.get("/kullanicilar", adminOnly, admin.users);
router.post("/kullanicilar/:id/rol", adminOnly, admin.changeRole);
router.post("/kullanicilar/:id/engelle", adminOnly, admin.banUser);
router.post("/kullanicilar/:id/engeli-kaldir", adminOnly, admin.unbanUser);

// Siparişler ve dışa aktarma
router.get("/siparisler", adminOnly, admin.orders);
router.get("/siparisler.csv", adminOnly, admin.ordersCsv);

// Bülten aboneleri
router.get("/bulten", adminOnly, admin.subscribers);
router.get("/bulten.csv", adminOnly, admin.subscribersCsv);
router.post("/bulten/:id/sil", adminOnly, admin.deleteSubscriber);

// Giden e-postalar (simülasyon: şifre sıfırlama vb.)
router.get("/e-postalar", adminOnly, admin.outbox);

module.exports = router;
