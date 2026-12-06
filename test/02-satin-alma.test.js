// Bilet satın alma akışı: rol kuralları, limitler, kuponlar, ödeme, iptal, VIP, yönetici işlemleri
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");

before(h.startServer);
after(h.stopServer);

const DERBI = "/etkinlik/derbi-gecesi-istanbul-kartallari-bogaz-yildizlari";
const KONSER = "/etkinlik/yildizlar-altinda-buyuk-konser";
const BASKET = "/etkinlik/basketbol-kupa-finali-ankara-kanatlari-izmir-dalgalari";
const SOYLESI = "/etkinlik/bilim-ve-gelecek-soylesisi";
const eventIdOf = (html) => html.match(/name="eventId" value="(\d+)"/)[1];
const qtyTypes = (html) => [...html.matchAll(/name="qty\[t(\d+)\]"/g)].map((m) => m[1]);

test("misafir biletleri görür ama alamaz; VIP biletler kilitli görünür", async () => {
  const g = h.client();
  const r = await g.req("/etkinlik/gece-yarisi-sohbetleri-canli-kayit");
  assert.match(r.text, /Misafir olarak biletleri görüntülüyorsunuz/);
  assert.doesNotMatch(r.text, /name="qty\[/);
  assert.match(r.text, /Yalnızca VIP/);
  assert.equal((await g.req("/odeme")).location, "/giris");
  const t = await g.token(DERBI);
  assert.equal((await g.req("/sepet", { method: "POST", form: { _csrf: t, eventId: 1, "qty[t1]": 1 } })).location, "/giris");
});

test("üye: VIP bileti elle hazırlanmış istekle bile alamaz", async () => {
  const u = await h.loggedIn("user");
  const page = (await u.req(DERBI)).text;
  const types = qtyTypes(page);
  assert.equal(types.length, 2, "üye yalnızca 2 türü seçebilmeli (VIP kilitli)");
  const vipTypeId = Number(types[types.length - 1]) + 1;
  const r = await u.post("/sepet", { eventId: eventIdOf(page), [`qty[t${vipTypeId}]`]: 1 }, DERBI);
  assert.match(r.text, /yalnızca VIP üyelere özeldir/);
});

test("üye: etkinlik başına 4 bilet limiti uygulanır", async () => {
  const u = await h.loggedIn("user");
  const page = (await u.req(DERBI)).text;
  assert.match(page, /aldığınız: 2/);
  const r = await u.post("/sepet", { eventId: eventIdOf(page), [`qty[t${qtyTypes(page)[0]}]`]: 3 }, DERBI);
  assert.match(r.text, /en fazla 4 bilet/);
});

test("üye: VIP ön satıştaki etkinlikten bilet alamaz", async () => {
  const u = await h.loggedIn("user");
  const r = await u.req(KONSER);
  assert.match(r.text, /VIP ön satış devam ediyor/);
  assert.doesNotMatch(r.text, /name="qty\[/);
});

test("üye: kupon kuralları, ödeme, QR biletler ve iptal", async () => {
  const u = await h.loggedIn("user");
  const page = (await u.req(BASKET)).text;
  let r = await u.req("/sepet", { method: "POST", form: { _csrf: await u.token(BASKET), eventId: eventIdOf(page), [`qty[t${qtyTypes(page)[1]}]`]: 2 } });
  assert.equal(r.location, "/odeme");
  r = await u.req("/odeme");
  assert.match(r.text, /1\.300 ₺/);
  const coupon = (code) => u.post("/odeme/kupon", { code }, "/odeme");
  assert.match((await coupon("VIP25")).text, /yalnızca VIP üyelere özeldir/);
  assert.match((await coupon("YAZ20")).text, /süresi dolmuş/);
  assert.match((await coupon("MAC100")).text, /Bu kuponu daha önce kullandınız/);
  assert.match((await coupon("yok")).text, /Geçersiz kupon/);
  r = await coupon("hosgeldin10");
  assert.match(r.text, /130 ₺ indirim/);
  assert.match(r.text, /1\.170 ₺/);
  r = await u.req("/odeme/onayla", { method: "POST", form: { _csrf: await u.token("/odeme") } });
  assert.match(r.location, /^\/biletlerim\/BH-/);
  const orderPath = r.location;
  r = await u.req(orderPath);
  assert.equal((r.text.match(/data:image\/png;base64/g) || []).length, 2, "2 QR kod");
  r = await u.post(orderPath + "/iptal", {}, orderPath);
  assert.match(r.text, /iptal edildi/);
  assert.match((await u.req("/biletlerim")).text, /İptal edildi/);
});

test("üye VIP üyelik alınca ön satıştaki etkinliğe erişir", async () => {
  const u = await h.loggedIn("user");
  const r = await u.post("/vip/satin-al", {}, "/vip");
  assert.match(r.text, /artık VIP üyesiniz/);
  assert.match((await u.req(KONSER)).text, /name="qty\[/);
});

test("VIP: VIP bileti alır; kupon kişi başı bir kez; kullanım limitli kupon", async () => {
  const v = await h.loggedIn("vip");
  const page = (await v.req(SOYLESI)).text;
  const types = qtyTypes(page);
  assert.equal(types.length, 2, "VIP iki türü de görmeli");
  let r = await v.req("/sepet", { method: "POST", form: { _csrf: await v.token(SOYLESI), eventId: eventIdOf(page), [`qty[t${types[1]}]`]: 2 } });
  assert.equal(r.location, "/odeme");
  assert.match((await v.post("/odeme/kupon", { code: "VIP25" }, "/odeme")).text, /Bu kuponu daha önce kullandınız/);
  assert.match((await v.post("/odeme/kupon", { code: "FLASH50" }, "/odeme")).text, /750 ₺ indirim/);
  r = await v.req("/odeme/onayla", { method: "POST", form: { _csrf: await v.token("/odeme") } });
  assert.match(r.location || "", /^\/biletlerim\/BH-/);
});

test("yönetici: panel sayfaları, etkinlik ve bilet türü ekleme, soru cevaplama, silme kuralları", async () => {
  const a = await h.loggedIn("admin");
  for (const p of ["/admin/kuponlar/1/duzenle", "/admin/haberler/1/duzenle", "/admin/sorular?durum=tumu", "/admin/kullanicilar?rol=vip&q=a", "/admin/siparisler?durum=cancelled"]) {
    assert.equal((await a.req(p)).status, 200, p);
  }
  // Dosya yükleyen (multipart) form: CSRF token adres satırında
  const t = await a.token("/admin/etkinlikler/yeni");
  const boundary = "----bh" + Date.now();
  const fields = { title: "Test Etkinliği Şölen", categoryId: "1", venue: "Test Salon", city: "Konya", summary: "x", description: "y", startsAt: "2030-02-01T20:00", saleStartsAt: "2026-01-01T10:00", published: "on" };
  const body = Object.entries(fields).map(([k, v]) => `--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`).join("") + `--${boundary}--\r\n`;
  const cookie = Object.entries(a.jar).map(([k, v]) => `${k}=${v}`).join("; ");
  let res = await fetch(`${h.BASE}/admin/etkinlikler?_csrf=${t}`, { method: "POST", headers: { Cookie: cookie, "Content-Type": `multipart/form-data; boundary=${boundary}` }, body, redirect: "manual" });
  assert.equal(res.status, 302);
  await res.arrayBuffer(); // yanıt bitmeden (oturum kaydedilmeden) sonraki isteğe geçme
  const newId = res.headers.get("location").match(/(\d+)/)[1];
  let r = await a.post(`/admin/etkinlikler/${newId}/bilet-turleri`, { name: "VIP Alan", price: "1000", capacity: "50", vipOnly: "on" }, `/admin/etkinlikler/${newId}/duzenle`);
  assert.match(r.text, /bilet türü eklendi/);
  assert.equal((await h.client().req("/etkinlik/test-etkinligi-solen")).status, 200, "yeni etkinliğin slug adresi");
  const q = (await a.req("/admin/sorular")).text.match(/\/admin\/sorular\/(\d+)\/cevapla/)[1];
  r = await a.post(`/admin/sorular/${q}/cevapla`, { answer: "Evet, mevcut." }, "/admin/sorular");
  assert.match(r.text, /cevaplandı/);
  r = await a.post(`/admin/etkinlikler/${newId}/sil`, {}, "/admin/etkinlikler");
  assert.match(r.text, /Etkinlik silindi/);
  r = await a.post("/admin/etkinlikler/1/sil", {}, "/admin/etkinlikler");
  assert.match(r.text, /silinemez/, "siparişi olan etkinlik silinemez");
  res = await fetch(`${h.BASE}/admin/etkinlikler`, { method: "POST", headers: { Cookie: cookie, "Content-Type": `multipart/form-data; boundary=${boundary}` }, body, redirect: "manual" });
  assert.equal(res.status, 403, "token'sız multipart istek reddedilir");
});
