# BiletHane – Etkinlik Bilet Satış Sitesi

MYAZ470 İnternet ve Web Programlama dersi final projesi.
Konser, maç, talk show, stand-up, tiyatro ve festival biletlerinin satıldığı; **misafir, üye ve VIP üye** olmak üzere üç kullanıcı tipinin farklı yetkilerle kullandığı bir web sitesi.

**Teknolojiler:** Node.js · Express 5 · EJS · Sequelize + MySQL · JSON API (fetch + async/await) · Bootstrap 5 · express-session · bcrypt · multer · Chart.js · PDFKit · node:test

---

## Kurulum ve çalıştırma

**Gereksinimler:** Node.js 22+ ve MySQL. En kolay yol [XAMPP](https://www.apachefriends.org/): kurduktan sonra **XAMPP Control Panel**'den **MySQL**'in yanındaki **Start** butonuna basın. Veritabanı bilgileri `.env` dosyasından okunur (`.env.example` dosyasını `.env` adıyla kopyalayıp düzenleyin); `.env` yoksa XAMPP'ın varsayılan ayarları (kullanıcı `root`, şifre boş) kullanılır. `bilethane` veritabanı ilk çalıştırmada otomatik oluşturulur.

```bash
npm install        # paketleri kur
npm run seed       # veritabanını oluştur ve örnek verileri yükle
npm run dev        # geliştirme sunucusu (nodemon)  -> http://localhost:3000
# veya
npm start

npm test           # tüm testler (ayrı SQLite test veritabanıyla; MySQL gerekmez)
npm run test:mysql # tüm testler MySQL üzerinde (bilethane_test veritabanı)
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
| Editör | `editor@bilethane.test` | `Editor123!` |

> Editör hesabı `npm run seed` ile oluşturulur. Veritabanınızı bu sürümden önce yüklediyseniz `npm run seed` komutunu tekrar çalıştırın (örnek veriler baştan yüklenir) ya da yönetici olarak bir üyenin rolünü panelden "Editör" yapın.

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

| Özellik | Misafir | Üye | VIP Üye | Editör | Yönetici |
|---|:-:|:-:|:-:|:-:|:-:|
| Etkinlikleri ve biletleri görme | ✔ | ✔ | ✔ | ✔ | ✔ |
| Bilet satın alma | – | ✔ | ✔ | – | – |
| Kupon kodu kullanma | – | ✔ | ✔ | – | – |
| VIP'e özel kuponlar | – | – | ✔ | – | – |
| VIP'e özel biletler (VIP alan, loca, ön sıra) | – (kilitli görünür) | – (kilitli görünür) | ✔ | – | – |
| VIP ön satışa erişim | – | – | ✔ | – | – |
| Etkinlik başına bilet limiti | – | 4 | 10 | – | – |
| Soru sorma / kendi sorusunu silme | – | ✔ | ✔ | Cevaplar | Cevaplar |
| Panel: duyuru, galeri, soru-cevap, değerlendirme, bilet kontrolü | – | – | – | ✔ | ✔ |
| Panel: genel bakış, etkinlik, kategori, kupon, sipariş, kullanıcı, bülten, e-postalar | – | – | – | – | ✔ |
| Kullanıcı engelleme, rol verme | – | – | – | – | ✔ |

- **Misafir**, giriş yapmamış ziyaretçidir; veritabanında kaydı yoktur.
- **Editör**, yalnızca içerik yöneten sınırlı yöneticidir: satış rakamlarını, siparişleri ve kullanıcı bilgilerini göremez (`routes/admin.js`).
- Yönetici bir üyeyi **engelleyebilir** (isteğe bağlı sebep ile): açık oturumu hemen düşer ve tekrar giriş yapamaz. Yöneticiler engellenemez.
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
| **Planlanmış duyuru** | İleri tarihli duyurular yayın tarihine kadar ziyaretçilere, site haritasına ve aramaya görünmez; yönetici/editör önizleyebilir | `/admin/haberler` |
| **Duyuru sayfalama ve filtre** | Duyurular 9'ar 9'ar sayfalanır; Tümü / Duyurular / Haberler sekmeleri | `/haberler?tur=duyuru&sayfa=2` |
| **Galeri: toplu yükleme ve düzenleme** | Aynı anda 10 resme kadar yükleme; başlık ve etkinlik sonradan düzenlenebilir | `/admin/galeri` |
| **Çevrimiçi üye listesi** | Genel bakışta son 5 dakikada aktif olan üyelerin adı, rolü ve son görülme zamanı | `/admin` |
| **Şifremi unuttum** | 1 saat geçerli, tek kullanımlık sıfırlama bağlantısı. Ders projesi olduğu için gerçek e-posta gönderilmez; e-postalar panelde *Giden E-postalar* sayfasında görünür | `/sifremi-unuttum`, `/admin/e-postalar` |
| **robots.txt** | Arama motorlarına panel/ödeme/profil gibi sayfaları taramamasını ve site haritasının yerini bildirir; `sitemap.xml` sayfaların son güncellenme tarihini (`lastmod`) içerir | `/robots.txt` |
| **Hava durumu** | Etkinlik sayfasında etkinlik saatine ait hava tahmini (sıcaklık, yağış ihtimali, rüzgâr). Sunucu ücretsiz Open-Meteo servisinden mekanın konumuyla JSON çeker, 30 dakika önbellekte tutar; tarayıcı bunu `fetch` ile sitenin kendi API'sinden alır. Tahmin etkinliğe 16 gün kala görünür. | Etkinlik sayfası · `helpers/weather.js` |
| **Şu an X kişi bakıyor** | Etkinlik sayfası açıkken tarayıcı 15 saniyede bir haber verir; son 45 saniyede haber veren ziyaretçiler sayılır. Aynı kişi birden çok kez sayılmaz, sekme arka plandayken istek atılmaz. | Etkinlik sayfası · `middleware/counters.js` `trackViewer` |
| **Erken kuşak fiyatı** | Bilet türünün ilk N bileti indirimli fiyattan satılır, sonra fiyat kendiliğinden normale döner (ör. ilk 300 bilet 680 ₺, sonra 850 ₺). Bir siparişte kalan erken kuşak biletleri düşük, diğerleri normal fiyattan hesaplanır; aynı anda alan iki kişi kotayı aşamaz. | Etkinlik sayfası, kartlar, panelde bilet türleri · `helpers/sale.js` |
| **Kamerayla QR okuma** | Kapıda bilet kontrolünde telefonun veya bilgisayarın kamerasıyla biletteki QR kod okutulur (jsQR kütüphanesi); okununca bilet hemen kontrol edilir ve sıradaki kişi için kamera yeniden açılır. Tarayıcılar kamerayı yalnızca HTTPS veya localhost'ta açar. | `/admin/bilet-kontrol` · `public/js/qr-scanner.js` |
| **Excel'e aktarma** | Siparişler ve bülten aboneleri Türkçe Excel ile uyumlu CSV olarak | `/admin/siparisler`, `/admin/bulten` |

> Zamanlanmış işler (satış alarmı, hatırlatma, bekleme listesi süresi) sunucu açıkken her dakika çalışır. Sonradan eklenen veritabanı sütunları sunucu açılışında mevcut tablolara otomatik eklenir; veriler silinmez.

---

## JSON API

Sitenin verileri `/api` altında JSON olarak da sunulur ([routes/api.js](routes/api.js), [controller/api.js](controller/api.js)). Sayfalar bu adresleri tarayıcıda **fetch + async/await** ile kullanır ([public/js/app.js](public/js/app.js)).

| Yöntem | Adres | Açıklama | Sitede nerede kullanılıyor |
|---|---|---|---|
| GET | `/api` | Uç noktaların listesi | — |
| GET | `/api/kategoriler` | Kategoriler ve etkinlik sayıları | — |
| GET | `/api/etkinlikler?q=&kategori=&sehir=&limit=` | Yaklaşan etkinlikler | Menüdeki arama kutusunda **yazarken anlık sonuçlar** |
| GET | `/api/etkinlikler/:slug` | Etkinlik detayı, bilet türleri, kalan yerler | — |
| GET | `/api/etkinlikler/:slug/koltuklar/:id` | Dolu koltuklar | Koltuk planı **15 saniyede bir canlı güncellenir** |
| GET | `/api/etkinlikler/:slug/hava` | Etkinlik saatindeki hava tahmini (Open-Meteo'dan) | Etkinlik sayfasındaki **hava durumu kartı** |
| GET | `/api/etkinlikler/:slug/izleyenler` | Şu an sayfaya bakan kişi sayısı | **"Şu an X kişi bakıyor"** yazısı 15 saniyede bir güncellenir |
| GET | `/api/bildirimler` | Okunmamış bildirim sayısı (giriş gerekir) | Menüdeki **zil sayısı kendiliğinden yenilenir** |
| POST | `/api/favoriler/:id` | Favoriye ekle/çıkar (giriş + `X-CSRF-Token` başlığı) | Kalp ikonu **sayfa yenilenmeden** çalışır |

Hatalar `{ "error": "..." }` biçiminde ve uygun HTTP koduyla (401, 403, 404) döner. JavaScript kapalıysa sayfalar normal form gönderimiyle çalışmaya devam eder.

## Görseller: internetteki adreslerinden (link)

Etkinlik, duyuru ve galeri görselleri bilgisayardan yüklenebildiği gibi **internetteki adresleriyle (link)** de eklenebilir. Örnek verilerdeki tüm görseller [Unsplash](https://unsplash.com)'in ücretsiz kullanılabilen fotoğraflarıdır ve doğrudan oradan çekilir; veritabanında yalnızca adres saklanır (`seed.js` başındaki `EVENT_PHOTOS`).

- Panelde etkinlik ve duyuru formunda "Görselin internetteki adresi", galeride "Görsel adresleri (her satıra bir link)" alanı var.
- Güvenlik politikası (CSP) dış görsellere izin verir (`img-src https: http:`); adresler `readImageUrl` ile doğrulanır.
- İnternet bağlantısı yoksa veya adres bozuksa görselin yerine yer tutucu gösterilir (`public/js/app.js`).

## Geliştirici aracı: Alt + tıklama ile kodda göster

Geliştirme modunda (`npm start` / `npm run dev`) sitede **Alt tuşuna basılıyken** bir öğenin üzerine gelince öğe çerçevelenir ve hangi şablon dosyasının hangi satırında yazıldığı gösterilir (form ise gideceği adres de yazar). **Alt + tıklama** o dosyayı VS Code'da o satırda açar.

- Sunucu, EJS şablonlarını okurken her HTML etiketine `data-bh-src="views/site/event.ejs:286"` bilgisini ekler (`helpers/dev-inspector.js`). EJS kodlarına, tırnak içi değerlere ve script içeriğine dokunulmaz.
- Tarayıcıdaki `public/js/dev-inspector.js` bu bilgiyi okuyup `vscode://file/...` bağlantısını açar. Chrome ilk seferde "Visual Studio Code açılsın mı?" diye sorar.
- Yalnızca geliştirmede çalışır: `NODE_ENV=production` veya `test` iken kapalıdır; `.env` dosyasına `DEV_INSPECTOR=0` yazarak da kapatılabilir.

## Güvenlik

| Tehdit | Önlem | Kod |
|---|---|---|
| Yetkisiz erişim | Rol kontrolü (misafir / üye / VIP / yönetici); başkasının sipariş, bilet, PDF ve bildirimine erişim engelli | `middleware/auth.js`, controller'lar |
| CSRF | Tüm POST isteklerinde oturuma özel token (formda gizli alan, API'de `X-CSRF-Token` başlığı) | `middleware/csrf.js` |
| SQL enjeksiyonu | Sorgular Sequelize ile parametreli; ham SQL'e kullanıcı girdisi eklenmez | `model/`, controller'lar |
| XSS | EJS çıktıları kaçışlı (`<%= %>`); istemci kodunda `innerHTML` yerine `textContent` | `views/`, `public/js/app.js` |
| Kaba kuvvet | Aynı IP + hesap için 15 dakikada 5 hatalı girişten sonra geçici engel; kayıt ve şifre sıfırlama istekleri için IP sınırı | `middleware/security.js` |
| Şifre sıfırlama | Bağlantı rastgele 256 bit, 1 saat geçerli, tek kullanımlık; veritabanında yalnızca SHA-256 özeti tutulur; yanıt e-postanın kayıtlı olup olmadığını belli etmez | `controller/auth.js` |
| Hesap engelleme | Engellenen kullanıcı her istekte kontrol edilir; açık oturumu düşer, giriş yapamaz | `middleware/auth.js` |
| Oturum | Şifreler bcrypt ile; girişte oturum kimliği yenilenir; çerez HttpOnly + SameSite | `controller/auth.js`, `middleware/session.js` |
| Tarayıcı saldırıları | Content-Security-Policy, X-Frame-Options, nosniff, Referrer-Policy | `middleware/security.js` |
| Açık yönlendirme | Giriş sonrası yalnızca site içi adreslere dönülür | `controller/auth.js` |
| Dosya yükleme | Yalnızca JPG/PNG/WEBP/GIF, en fazla 5 MB, rastgele dosya adı | `middleware/upload.js` |
| Görsel adresi (link) | Yalnızca `http(s)://` adresleri; tırnak, boşluk, parantez ve `javascript:` gibi adresler reddedilir | `middleware/upload.js` `readImageUrl` |
| Fiyat manipülasyonu | Tutar, indirim ve kontenjan her zaman sunucuda, transaction içinde hesaplanır | `controller/order.js` |
| Veritabanı | Uygulama yalnızca kendi veritabanlarına yetkili ayrı kullanıcıyla bağlanır; şifreler `.env`'de | `config/db.js` |

**XAMPP için önerilen ayarlar:** MySQL `root` kullanıcısına şifre verin, phpMyAdmin'i şifreli girişe (`auth_type = 'cookie'`) çevirin ve `my.ini` dosyasında `bind-address=127.0.0.1` ile MySQL'i yalnızca kendi bilgisayarınıza açın.

## Testler

```bash
npm test            # SQLite test veritabanıyla (MySQL gerekmez)
npm run test:mysql  # MySQL test veritabanıyla (bilethane_test)
```

Testler Node.js'in kendi test aracıyla (`node:test`) yazıldı; ek paket gerekmez. Her test dosyası kendi sunucusunu **ayrı bir test veritabanıyla** (port 3100) başlatır; geliştirme veritabanınıza dokunulmaz.

| Dosya | Kapsam |
|---|---|
| `01-sayfalar-ve-kriterler` | Hocanın 10 kriterinin her biri, tüm sayfalar, admin sayfalarının rol matrisi |
| `02-satin-alma` | Rol kuralları, bilet limiti, ön satış, kuponlar, ödeme, QR, iptal, VIP, yönetici işlemleri |
| `03-filtre-profil-kapi` | Tarih filtreleri, profil/şifre değiştirme, kapıda bilet kontrolü |
| `04-ek-ozellikler` | Öneriler, favoriler, değerlendirme, bildirimler, zamanlanmış işler, puan, grup indirimi, otomatik VIP, hediye, PDF, koltuk, bekleme listesi, takvim, bülten, CSV |
| `05-guvenlik` | CSRF, yetki yükseltme, IDOR, XSS, SQL enjeksiyonu, kaba kuvvet, oturum sabitleme, şifre saklama, güvenlik başlıkları, açık yönlendirme, dosya yükleme, fiyat/adet manipülasyonu |
| `06-json-api` | API yanıt biçimi, filtreler, hata kodları, giriş ve CSRF gereksinimleri |
| `07-yonetim-ve-icerik` | Planlanmış duyurular, robots.txt / lastmod, duyuru sayfalama ve filtre, galeri toplu yükleme/düzenleme, editör yetki tablosu, çevrimiçi üye listesi, kullanıcı engelleme, şifremi unuttum, kendi sorusunu silme |
| `08-gelistirici-araci` | Alt + tıklama aracının şablonlara doğru dosya:satır eklemesi, EJS kodunu bozmaması, tüm şablonların derlenmesi, üretimde kapalı olması |
| `09-gorsel-linkleri` | Görsellerin internetteki adreslerinden (link) eklenmesi, tehlikeli adreslerin reddedilmesi |
| `10-hava-izleyen-erken-qr` | Hava durumu (sahte servisle, internet gerekmez), "şu an X kişi bakıyor", erken kuşak fiyatı ve panel doğrulaması, kamerayla QR okuma sayfası |

---

## Değerlendirme kriterleri ve projedeki karşılıkları

| Kriter | Nerede? |
|---|---|
| **Site Map** | `/site-haritasi` (HTML: sayfalar, kategoriler, yaklaşan ve geçmiş etkinlikler, duyurular, üye sayfaları), `/sitemap.xml` (arama motorları için, `lastmod` ve `priority` ile) ve `/robots.txt` – `controller/site.js` |
| **Ziyaretçi Sayacı** | **IP tabanlı:** aynı IP adresi 24 saatte yalnızca bir kez sayılır; sayfayı yenilemek (F5), başka sayfaya geçmek, yeni tarayıcı açmak veya çerez silmek sayıyı artırmaz, 24 saat sonra tekrar gelince sayılır. IP'ler açık değil SHA-256 özeti olarak saklanır (`Visitors` tablosu); toplam `Counters`, günlük sayılar `VisitDays` tablosunda. Altbilgide toplam ve bugünkü sayı, panelde 14 günlük grafik – `middleware/counters.js` |
| **Online Kullanıcı Sayısı** | Son 5 dakikada siteye istek yapan ziyaretçiler (üye/misafir ayrımıyla). Çerezli ziyaretçi oturumuyla, çerez saklamayan istemci IP'siyle tanınır; sayfa yenilemek sayıyı şişirmez. Yönetim panelinde çevrimiçi üyelerin isim listesi – `middleware/counters.js` |
| **Duyuru-Haber Modülü** | `/haberler` (sayfalama, duyuru/haber filtresi), `/haber/:slug`; panelden ekle/düzenle/sil, görsel yükleme veya görsel adresi (link), etkinlikle ilişkilendirme, ileri tarihli (planlanmış) yayın |
| **Resim Galerisi** | `/galeri` (etkinliğe göre filtre, büyütme); panelden toplu yükleme (10 resme kadar) veya görsel adresleriyle (link) ekleme, başlık/etkinlik düzenleme, silme – `middleware/upload.js` (multer, tür ve boyut kontrolü) |
| **Admin Panel ve Kullanıcı Yetkilendirmesi** | `/admin`; roller: user / vip / editor / admin (editör yalnızca içerik yönetir), kullanıcı engelleme, şifremi unuttum – `middleware/auth.js` (`requireLogin`, `requireRole`), `routes/admin.js`, bcrypt ile şifre, oturum sabitleme koruması |
| **CSRF** | Tüm POST isteklerinde token kontrolü – `middleware/csrf.js` (Synchronizer Token yöntemi) |
| **Slugify** | `/etkinlik/yildizlar-altinda-buyuk-konser`, `/kategori/mac`, `/haber/...` – `helpers/slug.js` (Türkçe karakter desteği, benzersiz slug) |
| **Soru-Cevap** | `/soru-cevap` (genel sorular) ve her etkinlik sayfasında soru-cevap; panelden cevaplama; üye kendi sorusunu silebilir |
| **Tasarım, Düzen, Emek** | Bootstrap 5 tabanlı özel tema, mobil uyumlu; MVC klasör yapısı |

---

## Klasör yapısı

```
bilethane/
├── index.js              # Uygulama girişi, middleware sırası
├── seed.js               # Örnek veri yükleyici
├── .env.example          # Veritabanı bağlantı ayarları şablonu (.env git'e yüklenmez)
├── config/db.js          # Veritabanı bağlantısı (MySQL / SQLite)
├── model/index.js        # Sequelize modelleri ve ilişkiler
├── controller/           # auth, site, order (sepet/ödeme/biletler), member (favori, yorum, bildirim), profile, admin, api (JSON)
├── routes/               # auth.js, site.js, admin.js, api.js
├── middleware/           # session, csrf, security (başlıklar, giriş sınırı), auth, counters, flash, upload, locals
├── helpers/              # slug, format, sale, recommend, waitlist, seats, jobs, notify, pdf, weather, dev-inspector
├── views/                # EJS şablonları (site/, auth/, admin/, partials/)
├── public/               # css, js (fetch + async/await kodları: public/js/app.js), img, uploads
└── test/                 # node:test ile otomatik testler (npm test)
```

## Veritabanı ayarları

Bağlantı bilgileri `.env` dosyasından okunur ([.env.example](.env.example)): `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASS`, `DB_NAME`. Şifreler kodda tutulmaz ve `.env` git'e yüklenmez. Önerilen kurulum: uygulama `root` yerine yalnızca `bilethane` ve `bilethane_test` veritabanlarına yetkili ayrı bir MySQL kullanıcısıyla (`bilethane_app`) bağlanır.

MySQL kurulu olmayan bir bilgisayarda hızlıca denemek için SQLite da desteklenir (veri `data/bilethane.sqlite` dosyasında tutulur):

```powershell
$env:DB_DIALECT = "sqlite"; npm.cmd run seed; npm.cmd run dev
```
