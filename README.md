# BiletHane – Etkinlik Bilet Satış Sitesi

MYAZ470 İnternet ve Web Programlama dersi final projesi.
Konser, maç, talk show, stand-up, tiyatro ve festival biletlerinin satıldığı; **misafir, üye ve VIP üye** olmak üzere üç kullanıcı tipinin farklı yetkilerle kullandığı bir web sitesi.

**Teknolojiler:** Node.js · Express 5 · EJS · Sequelize (SQLite / MySQL) · Bootstrap 5 · express-session · bcrypt · multer · Chart.js

---

## Kurulum ve çalıştırma

```bash
npm install        # paketleri kur
npm run seed       # veritabanını oluştur ve örnek verileri yükle
npm run dev        # geliştirme sunucusu (nodemon)  -> http://localhost:3000
# veya
npm start
```

> `npm run seed` veritabanını **sıfırlar**. Tekrar çalıştırırsanız tüm veriler örnek verilerle yeniden oluşturulur.

### Demo hesaplar

| Rol | E-posta | Şifre |
|---|---|---|
| Yönetici | `admin@bilethane.test` | `Admin123!` |
| Üye | `uye@bilethane.test` | `Uye12345` |
| VIP Üye | `vip@bilethane.test` | `Vip12345` |

Misafir olarak denemek için giriş yapmadan siteyi gezmeniz yeterli.

### Örnek kupon kodları

| Kod | Açıklama |
|---|---|
| `HOSGELDIN10` | Tüm üyelere %10 indirim |
| `VIP25` | Yalnızca VIP üyeler, %25 indirim |
| `MAC100` | Yalnızca Maç kategorisi, min. 500 ₺ sepette 100 ₺ indirim |
| `FLASH50` | %50 indirim, toplam 5 kullanım limiti |
| `YAZ20` | Süresi dolmuş kupon (hata mesajını göstermek için) |

---

## Kullanıcı tipleri

| Özellik | Misafir | Üye | VIP Üye | Yönetici |
|---|:-:|:-:|:-:|:-:|
| Etkinlikleri ve biletleri görme | ✔ | ✔ | ✔ | ✔ |
| Bilet satın alma | – | ✔ | ✔ | – |
| Kupon kodu kullanma | – | ✔ | ✔ | – |
| VIP'e özel kuponlar | – | – | ✔ | – |
| VIP'e özel biletler (VIP alan, loca, ön sıra) | – (kilitli görünür) | – (kilitli görünür) | ✔ | – |
| VIP ön satışa erişim | – | – | ✔ | – |
| Etkinlik başına bilet limiti | – | 4 | 10 | – |
| Soru sorma | – | ✔ | ✔ | Cevaplar |
| Yönetim paneli | – | – | – | ✔ |

- **Misafir**, giriş yapmamış ziyaretçidir; veritabanında kaydı yoktur.
- Bir üye **VIP Üyelik** sayfasından (ödeme simülasyonu) VIP olabilir veya yönetici panelden VIP rolü verebilir.
- Örnek: *Yıldızlar Altında Büyük Konser* 20.000 kişiliktir; 15.000 Genel Alan + **5.000 VIP Alan** (yalnızca VIP).

## Satış kuralları

- Her etkinliğin birden çok **bilet türü** ve her türün kendi **kontenjanı** vardır. Kontenjan aşılamaz (satın alma işlemi veritabanı transaction'ı içinde ve koşullu güncellemeyle yapılır).
- **Satış aşamaları:** Yakında → VIP ön satış (yalnızca VIP) → Genel satış → Geçmiş.
- **Kuponlar:** yüzde veya sabit tutar; son kullanma tarihi, toplam kullanım limiti, minimum sepet tutarı, kategori kısıtı ve "yalnızca VIP" seçenekleri. Her kupon kişi başı bir kez kullanılır.
- **Biletlerim:** her bilet için QR kodlu e-bilet. Etkinliğe 24 saatten fazla varsa sipariş iptal edilip iade alınabilir (kontenjan ve kupon geri döner).
- Ödeme **simülasyondur**; kart bilgisi istenmez.
- **Kapıda bilet kontrolü** (`/admin/bilet-kontrol`): yönetici bilet kodunu veya QR içeriğini girer; sonuç *Geçerli / Kullanılmış / İptal / Bulunamadı* olarak gösterilir. Girişi onaylanan bilet ikinci kez kullanılamaz, yanlış girişler geri alınabilir. Kullanılmış bilet içeren sipariş iptal edilemez.
- **Profil** (`/profil`): ad/e-posta güncelleme (e-posta değişikliği için mevcut şifre istenir) ve şifre değiştirme.

---

## Değerlendirme kriterleri ve projedeki karşılıkları

| Kriter | Nerede? |
|---|---|
| **Site Map** | `/site-haritasi` (HTML) ve `/sitemap.xml` (arama motorları için) – `controller/site.js` |
| **Ziyaretçi Sayacı** | Her yeni oturum bir kez sayılır, toplam değer veritabanındaki `Counters` tablosunda – `middleware/counters.js` (altbilgide ve panelde görünür) |
| **Online Kullanıcı Sayısı** | Son 5 dakikada istek yapan oturumlar; üye/misafir ayrımıyla – `middleware/counters.js` |
| **Duyuru-Haber Modülü** | `/haberler`, `/haber/:slug`; panelden ekle/düzenle/sil, görsel yükleme, etkinlikle ilişkilendirme, duyuru/haber ayrımı |
| **Resim Galerisi** | `/galeri` (etkinliğe göre filtre, büyütme); panelden yükleme/silme – `middleware/upload.js` (multer, tür ve boyut kontrolü) |
| **Admin Panel ve Kullanıcı Yetkilendirmesi** | `/admin`; roller: user / vip / admin – `middleware/auth.js` (`requireLogin`, `requireRole`), bcrypt ile şifre, oturum sabitleme koruması |
| **CSRF** | Tüm POST isteklerinde token kontrolü – `middleware/csrf.js` (Synchronizer Token yöntemi) |
| **Slugify** | `/etkinlik/yildizlar-altinda-buyuk-konser`, `/kategori/mac`, `/haber/...` – `helpers/slug.js` (Türkçe karakter desteği, benzersiz slug) |
| **Soru-Cevap** | `/soru-cevap` (genel sorular) ve her etkinlik sayfasında soru-cevap; panelden cevaplama |
| **Tasarım, Düzen, Emek** | Bootstrap 5 tabanlı özel tema, mobil uyumlu; MVC klasör yapısı |

---

## Klasör yapısı

```
bilethane/
├── index.js              # Uygulama girişi, middleware sırası
├── seed.js               # Örnek veri yükleyici
├── config/db.js          # Veritabanı bağlantısı (SQLite / MySQL)
├── model/index.js        # Sequelize modelleri ve ilişkiler
├── controller/           # auth, site, order (sepet/ödeme/biletler), admin
├── routes/               # auth.js, site.js, admin.js
├── middleware/           # session, csrf, auth, counters, flash, upload, locals
├── helpers/              # slug, format, sale (satış kuralları), poster
├── views/                # EJS şablonları (site/, auth/, admin/, partials/)
└── public/               # css, js, img, uploads (yüklenen resimler)
```

## MySQL'e geçiş

Varsayılan veritabanı SQLite'tır (`data/bilethane.sqlite`, kurulum gerektirmez). MySQL kullanmak için:

1. MySQL'de boş bir `bilethane` veritabanı oluşturun.
2. `config/db.js` içindeki `DIALECT` değerini `"mysql"` yapın ve `MYSQL` ayarlarını (kullanıcı, şifre) düzenleyin
   (veya ortam değişkenleriyle: `DB_DIALECT=mysql DB_USER=root DB_PASS=... npm run seed`).
3. `npm run seed` ve `npm start`.
