# BiletHane – Etkinlik Bilet Satış Sitesi

MYAZ470 İnternet ve Web Programlama dersi final projesi.
Konser, maç, talk show, stand-up, tiyatro ve festival biletlerinin satıldığı; **misafir, üye ve VIP üye** olmak üzere üç kullanıcı tipinin farklı yetkilerle kullandığı bir web sitesi.

**Teknolojiler:** Node.js · Express 5 · EJS · Sequelize + MySQL · Bootstrap 5 · express-session · bcrypt · multer · Chart.js

---

## Kurulum ve çalıştırma

**Gereksinimler:** Node.js 18+ ve MySQL. En kolay yol [XAMPP](https://www.apachefriends.org/): kurduktan sonra **XAMPP Control Panel**'den **MySQL**'in yanındaki **Start** butonuna basın. Proje XAMPP'ın varsayılan ayarlarıyla (kullanıcı `root`, şifre boş, port `3306`) çalışır; `bilethane` veritabanı ilk çalıştırmada otomatik oluşturulur.

```bash
npm install        # paketleri kur
npm run seed       # veritabanını oluştur ve örnek verileri yükle
npm run dev        # geliştirme sunucusu (nodemon)  -> http://localhost:3000
# veya
npm start
```

> Windows PowerShell "running scripts is disabled" hatası verirse komutları `npm.cmd run seed`, `npm.cmd run dev` şeklinde yazın.
>
> `npm run seed` veritabanını **sıfırlar**. Tekrar çalıştırırsanız tüm veriler örnek verilerle yeniden oluşturulur.
>
> Tabloları phpMyAdmin'de görmek için XAMPP'ta Apache'yi de başlatıp http://localhost/phpmyadmin adresinden `bilethane` veritabanını açın.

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

## Ek özellikler

| Özellik | Açıklama | Nerede |
|---|---|---|
| **Kişiye özel öneriler** | Üyenin bilet aldığı ve favorilediği etkinliklerin kategorisi (3 puan) ve şehri (2 puan) puanlanır; bileti alınmış etkinlikler önerilmez. Neden önerildiği kartta yazar. | Ana sayfa · `helpers/recommend.js` |
| **En çok satanlar / Benzer etkinlikler** | Son 7 günün en çok satanları sıra numarasıyla; etkinlik sayfasında aynı kategori/şehirden etkinlikler | Ana sayfa, etkinlik sayfası |
| **Favoriler** | Kartlardaki kalp ikonu; favoriler önerileri de etkiler | `/favorilerim` |
| **Değerlendirme** | Etkinlik bittikten sonra yalnızca bileti olanlar 1–5 yıldız + yorum bırakır (kişi başı bir tane, güncellenebilir). Yönetici uygunsuz yorumları siler. | Etkinlik sayfası, `/etkinlikler?gecmis=1`, `/admin/degerlendirmeler` |
| **Satış alarmı** | "Satış başlayınca haber ver"; VIP'lere ön satış başlayınca, diğerlerine genel satışta bildirim | Etkinlik sayfası · `helpers/jobs.js` |
| **Site içi bildirimler** | Menüdeki zil: satış başladı, etkinliğe 1 gün kaldı, sorunuz cevaplandı, bilet hediye edildi, bekleme listesinde sıra geldi, sipariş onayı, otomatik VIP | `/bildirimler` |
| **Sadakat puanı** | Her 20 ₺'ye 1 puan; 1 puan = 1 ₺; ödemede tutarın en fazla yarısı puanla ödenebilir. İptalde puanlar geri alınır/iade edilir. | Ödeme, profil |
| **Otomatik VIP** | Toplam harcaması 10.000 ₺'yi geçen üye otomatik VIP olur | `controller/order.js` |
| **Grup indirimi** | Tek siparişte 4 ve üzeri bilette otomatik %10 | Ödeme |
| **Bilet hediye etme** | Bilet e-posta ile başka bir üyeye aktarılır; QR kod alıcıya geçer. VIP biletler yalnızca VIP'lere hediye edilebilir. | Sipariş sayfası, `/bilet/:kod` |
| **PDF bilet** | QR kodlu e-biletler PDF olarak (Türkçe karakter destekli) | `/biletlerim/:kod/pdf` · `helpers/pdf.js` |
| **Bekleme listesi** | Tükenen bilet türüne sıraya girilir; yer açılınca sıradakine 24 saatliğine 1 bilet ayrılır, süre dolarsa sıradakine geçer | Etkinlik sayfası · `helpers/waitlist.js` |
| **Koltuk seçimi** | Panelden "sıra × koltuk" düzeni girilen bilet türleri salon planından koltuk seçilerek satılır (ör. Hamlet, talk show) | `/etkinlik/:slug/koltuk/:tür` · `helpers/seats.js` |
| **Takvim** | Etkinliklerin aylık takvim görünümü | `/takvim` |
| **Mekan haritası, paylaşma** | OpenStreetMap haritası, WhatsApp / X / bağlantı kopyalama | Etkinlik sayfası |
| **Koyu tema** | Menüdeki ay/güneş düğmesi; tercih tarayıcıda saklanır | Tüm site |
| **Bülten** | Altbilgiden abonelik; yönetici listeler | `/admin/bulten` |
| **Excel'e aktarma** | Siparişler ve bülten aboneleri Türkçe Excel ile uyumlu CSV olarak | `/admin/siparisler`, `/admin/bulten` |

> Zamanlanmış işler (satış alarmı, hatırlatma, bekleme listesi süresi) sunucu açıkken her dakika çalışır. Sonradan eklenen veritabanı sütunları sunucu açılışında mevcut tablolara otomatik eklenir; veriler silinmez.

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

## Veritabanı ayarları

Bağlantı ayarları [config/db.js](config/db.js) dosyasındadır (varsayılan: MySQL, `root`, şifresiz, `localhost:3306`, veritabanı `bilethane`). Farklı bir kullanıcı/şifre için dosyadaki `MYSQL` bloğunu düzenleyin veya `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASS`, `DB_NAME` ortam değişkenlerini verin.

MySQL kurulu olmayan bir bilgisayarda hızlıca denemek için SQLite da desteklenir (veri `data/bilethane.sqlite` dosyasında tutulur):

```powershell
$env:DB_DIALECT = "sqlite"; npm.cmd run seed; npm.cmd run dev
```
