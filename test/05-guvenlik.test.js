// Güvenlik (savunma) testleri: CSRF, yetkisiz erişim, başkasının verisine erişim (IDOR), XSS, SQL enjeksiyonu,
// kaba kuvvet koruması, oturum güvenliği, şifre saklama, güvenlik başlıkları, açık yönlendirme,
// dosya yükleme, fiyat/adet manipülasyonu
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");

before(h.startServer);
after(h.stopServer);

const register = async (name, email, extra = {}) => {
  const c = h.client();
  const r = await c.req("/kayit", { method: "POST", form: { _csrf: await c.token("/kayit"), name, email, password: "Test12345", password2: "Test12345", ...extra } });
  return { c, r };
};

test("CSRF: token'sız veya başka oturumun token'ıyla yapılan POST istekleri reddedilir", async () => {
  const u = await h.loggedIn("user");
  for (const p of ["/sepet", "/cikis", "/profil", "/soru", "/favori/1", "/vip/satin-al"]) {
    assert.equal((await u.req(p, { method: "POST", form: { x: "1" } })).status, 403, p);
  }
  const other = h.client();
  const foreignToken = await other.token("/");
  assert.equal((await u.req("/profil", { method: "POST", form: { _csrf: foreignToken, name: "Hacker", email: "uye@bilethane.test" } })).status, 403);
  const a = await h.loggedIn("admin");
  assert.equal((await a.req("/admin/kullanicilar/2/rol", { method: "POST", form: { role: "admin" } })).status, 403, "yönetici işlemi de token ister");
  const api = await u.req("/api/favoriler/1", { method: "POST" });
  assert.equal(api.status, 403);
  assert.match(api.headers.get("content-type"), /json/);
});

test("yetki: üye kendini yönetici yapamaz; kayıt formuna role=admin eklemek işe yaramaz", async () => {
  const u = await h.loggedIn("user");
  const { User } = h.models();
  const demo = await User.findOne({ where: { email: "uye@bilethane.test" } });
  const r = await u.req(`/admin/kullanicilar/${demo.id}/rol`, { method: "POST", form: { _csrf: await u.token("/"), role: "admin" } });
  assert.equal(r.status, 403);
  assert.equal((await demo.reload()).role, "user");
  await register("Rol Deneme", "roldeneme@ornek.test", { role: "admin" });
  assert.equal((await User.findOne({ where: { email: "roldeneme@ornek.test" } })).role, "user", "toplu atama (mass assignment) engelli");
  const a = await h.loggedIn("admin");
  const admin = await User.findOne({ where: { email: "admin@bilethane.test" } });
  const own = await a.post(`/admin/kullanicilar/${admin.id}/rol`, { role: "user" }, "/admin/kullanicilar");
  assert.match(own.text, /Kendi rolünüzü değiştiremezsiniz/);
});

test("IDOR: bir üye başkasının siparişini, biletini, PDF'ini, bildirimini göremez ve işlem yapamaz", async () => {
  const { User, Order, Ticket, Notification, Review } = h.models();
  const vipUser = await User.findOne({ where: { email: "vip@bilethane.test" } });
  const vipOrder = await Order.findOne({ where: { userId: vipUser.id, status: "paid" }, include: [Ticket] });
  const ticket = vipOrder.Tickets.find((t) => !t.holderId);
  const note = await Notification.create({ userId: vipUser.id, title: "Gizli bildirim" });
  const { c: stranger } = await register("Yabancı Üye", "yabanci@ornek.test");
  assert.equal((await stranger.req(`/biletlerim/${vipOrder.code}`)).status, 404, "sipariş sayfası");
  assert.equal((await stranger.req(`/biletlerim/${vipOrder.code}/pdf`)).status, 404, "PDF");
  assert.equal((await stranger.req(`/bilet/${ticket.code}`)).status, 404, "bilet sayfası");
  const t = await stranger.token("/");
  assert.equal((await stranger.req(`/biletlerim/${vipOrder.code}/iptal`, { method: "POST", form: { _csrf: t } })).status, 404, "iptal");
  assert.equal((await stranger.req(`/bilet/${ticket.code}/hediye`, { method: "POST", form: { _csrf: t, email: "yabanci@ornek.test" } })).status, 404, "hediye");
  assert.equal((await stranger.req(`/bildirimler/${note.id}`)).status, 404, "bildirim");
  assert.equal((await Order.findByPk(vipOrder.id)).status, "paid", "sipariş değişmedi");
  const review = await Review.findOne();
  assert.equal((await stranger.req(`/degerlendirme/${review.id}/sil`, { method: "POST", form: { _csrf: t } })).status, 403, "başkasının değerlendirmesi");
});

test("XSS: kullanıcı girdileri sayfaya kod olarak değil, metin olarak yazılır", async () => {
  const payload = "<script>alert('xss')</script>";
  const { c } = await register(`Ali ${payload}`, "xss@ornek.test");
  let r = await c.req("/");
  assert.ok(!r.text.includes(payload), "isim ham olarak basılmamalı");
  assert.match(r.text, /&lt;script&gt;alert/);
  await c.post("/soru", { body: `Soru <img src=x onerror=alert(1)> burada` }, "/soru-cevap");
  const a = await h.loggedIn("admin");
  r = await a.req("/admin/sorular");
  assert.ok(!r.text.includes("<img src=x onerror=alert(1)>"));
  assert.match(r.text, /&lt;img src=x onerror=alert\(1\)&gt;/);
  const g = h.client();
  r = await g.req(`/etkinlikler?q=${encodeURIComponent('"><script>alert(1)</script>')}`);
  assert.ok(!r.text.includes('"><script>alert(1)</script>'), "arama kutusuna yansıyan değer kaçışlı");
});

test("SQL enjeksiyonu: giriş, arama, adres ve kupon alanları etkilenmez", async () => {
  const inj = "' OR '1'='1";
  const g = h.client();
  assert.equal((await g.login(inj, inj)).status, 401);
  assert.equal((await g.login(`admin@bilethane.test' -- `, "x")).status, 401);
  let r = await g.req(`/etkinlikler?q=${encodeURIComponent("' OR 1=1 --")}`);
  assert.equal(r.status, 200);
  assert.match(r.text, /0 etkinlik bulundu/);
  assert.equal((await g.req(`/etkinlik/${encodeURIComponent("' OR 1=1--")}`)).status, 404);
  const api = await (await fetch(`${h.BASE}/api/etkinlikler?q=${encodeURIComponent("%' OR '1'='1")}`)).json();
  assert.equal(api.count, 0);
  const u = await h.loggedIn("user");
  const page = (await u.req("/etkinlik/basketbol-kupa-finali-ankara-kanatlari-izmir-dalgalari")).text;
  const typeId = page.match(/name="qty\[t(\d+)\]"/)[1];
  await u.post("/sepet", { eventId: page.match(/name="eventId" value="(\d+)"/)[1], [`qty[t${typeId}]`]: 1 }, "/");
  r = await u.post("/odeme/kupon", { code: inj }, "/odeme");
  assert.match(r.text, /Geçersiz kupon/);
});

test("kaba kuvvet koruması: 5 hatalı denemeden sonra doğru şifre bile geçici olarak reddedilir", async () => {
  const { c } = await register("Kaba Kuvvet", "kabakuvvet@ornek.test");
  void c;
  const g = h.client();
  for (let i = 0; i < 5; i++) assert.equal((await g.login("kabakuvvet@ornek.test", `yanlis${i}`)).status, 401);
  const blocked = await g.login("kabakuvvet@ornek.test", "Test12345");
  assert.equal(blocked.status, 429);
  assert.match(blocked.text, /Çok fazla hatalı giriş denemesi/);
  assert.equal((await h.client().login("vip@bilethane.test", "Vip12345")).status, 302, "diğer hesaplar etkilenmez");
});

test("oturum güvenliği: girişte oturum kimliği yenilenir; çerez HttpOnly ve SameSite", async () => {
  const c = h.client();
  const page = await c.req("/giris");
  const before = c.jar["bilethane.sid"];
  const cookieHeader = page.headers.get("set-cookie") || "";
  assert.match(cookieHeader, /HttpOnly/i);
  assert.match(cookieHeader, /SameSite=Lax/i);
  await c.login(...h.ACCOUNTS.user);
  assert.ok(c.jar["bilethane.sid"] && c.jar["bilethane.sid"] !== before, "oturum sabitleme (session fixation) engelli");
  await c.post("/cikis", {}, "/");
  assert.equal((await c.req("/biletlerim")).location, "/giris", "çıkıştan sonra korumalı sayfa açılmaz");
});

test("şifreler bcrypt ile saklanır ve hiçbir sayfada görünmez", async () => {
  const { User } = h.models();
  const u = await User.findOne({ where: { email: "uye@bilethane.test" } });
  assert.match(u.passwordHash, /^\$2[aby]\$10\$/);
  assert.notEqual(u.passwordHash, "Uye12345");
  const a = await h.loggedIn("admin");
  for (const p of ["/admin/kullanicilar", "/profil", "/api/etkinlikler"]) {
    const text = (await a.req(p)).text;
    assert.ok(!text.includes(u.passwordHash) && !text.includes("passwordHash"), p);
  }
});

test("güvenlik başlıkları gönderilir, sunucu teknolojisi gizlenir", async () => {
  const res = await fetch(h.BASE + "/");
  assert.match(res.headers.get("content-security-policy"), /frame-ancestors 'self'/);
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.equal(res.headers.get("x-frame-options"), "SAMEORIGIN");
  assert.ok(res.headers.get("referrer-policy"));
  assert.equal(res.headers.get("x-powered-by"), null);
});

test("açık yönlendirme: giriş sonrası yalnızca site içi adreslere dönülür", async () => {
  for (const next of ["//kotu-site.com", "https://kotu-site.com/x"]) {
    const c = h.client();
    await c.req(`/giris?next=${encodeURIComponent(next)}`);
    const r = await c.login(...h.ACCOUNTS.user);
    assert.equal(r.location, "/", next);
  }
  const c = h.client();
  await c.req("/giris?next=/favorilerim");
  assert.equal((await c.login(...h.ACCOUNTS.user)).location, "/favorilerim");
});

test("dosya yükleme: resim dışı dosyalar (HTML/SVG) reddedilir ve kaydedilmez", async () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const { GalleryImage } = h.models();
  const uploads = path.join(h.ROOT, "public", "uploads");
  const filesNow = () => fs.readdirSync(uploads).filter((f) => f !== "seed").length;
  const rowsBefore = await GalleryImage.count();
  const filesBefore = filesNow();
  const a = await h.loggedIn("admin");
  const t = await a.token("/admin/galeri");
  const cookie = Object.entries(a.jar).map(([k, v]) => `${k}=${v}`).join("; ");
  for (const [name, type] of [["kotu.html", "text/html"], ["kotu.svg", "image/svg+xml"]]) {
    const boundary = "----bh" + Math.random().toString(16).slice(2);
    const body = `--${boundary}\r\nContent-Disposition: form-data; name="title"\r\n\r\nx\r\n--${boundary}\r\nContent-Disposition: form-data; name="images"; filename="${name}"\r\nContent-Type: ${type}\r\n\r\n<script>alert(1)</script>\r\n--${boundary}--\r\n`;
    const res = await fetch(`${h.BASE}/admin/galeri?_csrf=${t}`, { method: "POST", headers: { Cookie: cookie, "Content-Type": `multipart/form-data; boundary=${boundary}` }, body, redirect: "manual" });
    assert.equal(res.status, 302);
    // Yanıtı sonuna kadar oku: sunucu oturumu (uyarı mesajını) yanıt bitmeden kaydeder.
    // Okumadan bir sonraki sayfayı istemek, tarayıcının yapmadığı bir zamanlama yarışı yaratır.
    await res.arrayBuffer();
    const after = await a.req("/admin/galeri");
    assert.match(after.text, /Yalnızca JPG, PNG, WEBP veya GIF/, name);
  }
  assert.equal(await GalleryImage.count(), rowsBefore, "veritabanına galeri kaydı eklenmedi");
  assert.equal(filesNow(), filesBefore, "diske dosya yazılmadı");
});

test("fiyat ve adet manipülasyonu: tutarı sunucu hesaplar, geçersiz adetler reddedilir", async () => {
  const u = await h.loggedIn("user");
  const url = "/etkinlik/kahkaha-maratonu-4-komedyen-tek-gece";
  const page = (await u.req(url)).text;
  const eventId = page.match(/name="eventId" value="(\d+)"/)[1];
  const typeId = page.match(/name="qty\[t(\d+)\]"/)[1];
  let r = await u.post("/sepet", { eventId, [`qty[t${typeId}]`]: 1, price: "1", total: "1" }, url);
  assert.match(r.text, /550 ₺/, "formdan gelen fiyat yok sayılır");
  r = await u.post("/sepet", { eventId, [`qty[t${typeId}]`]: -5 }, url);
  assert.match(r.text, /en az bir bilet seçin/);
  r = await u.post("/sepet", { eventId, [`qty[t${typeId}]`]: 1000 }, url);
  assert.match(r.text, /en fazla 4 bilet/);
});
