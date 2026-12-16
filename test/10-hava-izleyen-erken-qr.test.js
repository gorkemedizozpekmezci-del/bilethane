// Hava durumu (Open-Meteo), "şu an X kişi bakıyor", erken kuşak fiyatı ve kapıda kamerayla QR okuma testleri.
// Hava durumu için gerçek servis yerine aynı biçimde JSON döndüren sahte bir servis kullanılır (internet gerekmez).
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { Op } = require("sequelize");

// Sahte Open-Meteo: istenen günün 24 saatlik tahminini döndürür
const FAKE_PORT = 3199;
const weatherRequests = [];
const fake = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  weatherRequests.push(url);
  const day = url.searchParams.get("start_date");
  const hours = Array.from({ length: 24 }, (_, i) => `${day}T${String(i).padStart(2, "0")}:00`);
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify({
    hourly: {
      time: hours,
      temperature_2m: hours.map((_, i) => 5 + i * 0.5),
      precipitation_probability: hours.map(() => 40),
      weather_code: hours.map(() => 61),
      wind_speed_10m: hours.map(() => 18.4),
    },
  }));
});
process.env.WEATHER_API_URL = `http://127.0.0.1:${FAKE_PORT}/v1/forecast`;
const h = require("./helpers");

before(async () => {
  await new Promise((r) => fake.listen(FAKE_PORT, r));
  await h.startServer();
});
after(async () => {
  await h.stopServer();
  fake.close();
});

const DAY = 864e5;

test("hava durumu: 16 gün içindeki etkinlikte tahmin JSON olarak döner, uzakta ve geçmişte açıklama döner", async () => {
  const { Event } = h.models();
  const now = Date.now();
  const near = await Event.findOne({ where: { published: true, startsAt: { [Op.between]: [new Date(now + DAY), new Date(now + 14 * DAY)] } } });
  const far = await Event.findOne({ where: { published: true, startsAt: { [Op.gt]: new Date(now + 20 * DAY) } } });
  const past = await Event.findOne({ where: { published: true, startsAt: { [Op.lt]: new Date(now - DAY) } } });
  assert.ok(near && far && past, "örnek veride yakın, uzak ve geçmiş etkinlik var");
  const g = h.client();

  const r = await g.req(`/api/etkinlikler/${near.slug}/hava`);
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type"), /json/);
  const w = JSON.parse(r.text);
  const hour = new Date(near.startsAt).getHours();
  assert.equal(w.available, true);
  assert.equal(w.temperature, Math.round(5 + hour * 0.5), "etkinlik saatinin tahmini seçilir");
  assert.equal(w.precipitationProbability, 40);
  assert.equal(w.windSpeed, 18);
  assert.equal(w.text, "Yağmurlu");
  assert.equal(w.icon, "cloud-rain");
  const sent = weatherRequests.at(-1);
  assert.equal(Number(sent.searchParams.get("latitude")).toFixed(2), near.latitude.toFixed(2), "mekanın konumu gönderilir");
  assert.equal(sent.searchParams.get("timezone"), "Europe/Istanbul");

  const count = weatherRequests.length;
  await g.req(`/api/etkinlikler/${near.slug}/hava`);
  assert.equal(weatherRequests.length, count, "aynı tahmin önbellekten gelir, servise tekrar gidilmez");

  const wf = JSON.parse((await g.req(`/api/etkinlikler/${far.slug}/hava`)).text);
  assert.equal(wf.available, false);
  assert.match(wf.reason, /16 gün kala/);
  assert.equal(JSON.parse((await g.req(`/api/etkinlikler/${past.slug}/hava`)).text).available, false);
  assert.equal((await g.req("/api/etkinlikler/yok-boyle-etkinlik/hava")).status, 404);

  const page = (await g.req(`/etkinlik/${near.slug}`)).text;
  assert.match(page, /data-weather="\/api\/etkinlikler\/[^"]+\/hava"/);
});

test("hava durumu servisi çalışmazsa sayfa bozulmaz, açıklama döner", async () => {
  const { Event } = h.models();
  const near = await Event.findOne({ where: { published: true, startsAt: { [Op.between]: [new Date(Date.now() + DAY), new Date(Date.now() + 14 * DAY)] } } });
  await near.update({ latitude: near.latitude + 0.5 }); // önbellekte olmayan yeni adres
  fake.close();
  await new Promise((r) => setTimeout(r, 100));
  const w = JSON.parse((await h.client().req(`/api/etkinlikler/${near.slug}/hava`)).text);
  assert.equal(w.available, false);
  assert.match(w.reason, /alınamadı/);
  await new Promise((r) => fake.listen(FAKE_PORT, r));
});

test("şu an X kişi bakıyor: farklı ziyaretçiler sayılır, aynı kişi bir kez, sayfayı kapatan düşer", async () => {
  const { Event } = h.models();
  // Önceki testlerin sayfasını açmadığı (en uzak tarihli) iki etkinlik
  const [ev, other] = await Event.findAll({ where: { published: true, startsAt: { [Op.gt]: new Date() } }, order: [["startsAt", "DESC"]], limit: 2 });
  const api = `/api/etkinlikler/${ev.slug}/izleyenler`;
  const viewers = async (c) => JSON.parse((await c.req(api)).text).viewers;
  const [a, b, c] = [h.client(), h.client(), h.client()];
  for (const x of [a, b, c]) await x.req("/"); // her ziyaretçi kendi oturum çerezini alır

  const page = (await a.req(`/etkinlik/${ev.slug}`)).text;
  assert.match(page, /Şu an bu etkinliğe bakan tek kişi sizsiniz/);
  assert.match(page, /data-viewers="\/api\/etkinlikler\/[^"]+\/izleyenler"/);
  assert.equal(await viewers(b), 2);
  assert.equal(await viewers(c), 3);
  assert.equal(await viewers(a), 3, "aynı kişi tekrar haber verince sayı artmaz");
  assert.match((await b.req(`/etkinlik/${ev.slug}`)).text, /Şu an 3 kişi bu etkinliğe bakıyor/);
  assert.equal(JSON.parse((await a.req(`/api/etkinlikler/${other.slug}/izleyenler`)).text).viewers, 1, "her etkinlik ayrı sayılır");

  await new Promise((r) => setTimeout(r, 2300)); // testte pencere 2 saniye
  assert.equal(await viewers(a), 1, "haber vermeyenler (sayfayı kapatanlar) düşer");
  assert.equal((await a.req("/api/etkinlikler/yok/izleyenler")).status, 404);
});

test("erken kuşak: ilk biletler düşük fiyattan satılır, kota dolunca normal fiyata döner", async () => {
  const { Event, TicketType, Order, Ticket } = h.models();
  const ev = await Event.findOne({ where: { slug: "kahkaha-maratonu-4-komedyen-tek-gece" } });
  const tt = await TicketType.findOne({ where: { eventId: ev.id, vipOnly: false, seatRows: null } });
  const normal = tt.price;
  await tt.update({ earlyPrice: normal - 100, earlyQuota: tt.sold + 1 }); // tek erken kuşak bileti kaldı

  const u = await h.loggedIn("user");
  const url = `/etkinlik/${ev.slug}`;
  const page = (await u.req(url)).text;
  assert.match(page, /Erken kuşak · son 1/);
  assert.ok(page.includes(`<s>${normal.toLocaleString("tr-TR")} ₺</s>`), "normal fiyat üstü çizili görünür");

  const before = await Order.count();
  await u.post("/sepet", { eventId: ev.id, [`qty[t${tt.id}]`]: 2 }, url);
  const checkout = (await u.req("/odeme")).text;
  assert.match(checkout, /× 1 erken kuşak/);
  await u.req("/odeme/onayla", { method: "POST", form: { _csrf: await u.token("/odeme") } });
  assert.equal(await Order.count(), before + 1);
  const order = await Order.findOne({ order: [["id", "DESC"]] });
  assert.equal(order.subtotal, (normal - 100) + normal, "1 erken kuşak + 1 normal fiyat");
  const prices = (await Ticket.findAll({ where: { orderId: order.id } })).map((t) => t.price).sort((x, y) => x - y);
  assert.deepEqual(prices, [normal - 100, normal]);

  await tt.reload();
  assert.equal(tt.earlyQuota, tt.sold - 1);
  const after = (await u.req(url)).text;
  assert.doesNotMatch(after, new RegExp(`Erken kuşak · son`), "kota dolunca erken kuşak biter");

  const api = JSON.parse((await u.req(`/api/etkinlikler/${ev.slug}`)).text);
  const jt = api.ticketTypes.find((t) => t.id === tt.id);
  assert.deepEqual({ current: jt.currentPrice, left: jt.earlyBird.left }, { current: normal, left: 0 });
});

test("erken kuşak: panelde hatalı değerler reddedilir", async () => {
  const { TicketType } = h.models();
  const tt = await TicketType.findOne({ where: { vipOnly: false, seatRows: null }, order: [["id", "DESC"]] });
  const a = await h.loggedIn("admin");
  const from = `/admin/etkinlikler/${tt.eventId}/duzenle`;
  const base = { name: tt.name, description: tt.description, price: tt.price, capacity: tt.capacity, sortOrder: tt.sortOrder };

  // post() yönlendirmeyi izler; hata mesajı yönlendirilen sayfada bir kez gösterilir
  let r = await a.post(`/admin/bilet-turleri/${tt.id}`, { ...base, earlyPrice: tt.price + 10, earlyQuota: 5 }, from);
  assert.match(r.text, /Erken kuşak fiyatı normal fiyattan düşük olmalıdır/);
  r = await a.post(`/admin/bilet-turleri/${tt.id}`, { ...base, earlyPrice: 10 }, from);
  assert.match(r.text, /hem fiyatı hem bilet sayısını girin/);
  await a.post(`/admin/bilet-turleri/${tt.id}`, { ...base, earlyPrice: 10, earlyQuota: tt.capacity + 1 }, from);
  assert.equal((await tt.reload()).earlyPrice, null, "hatalı değer kaydedilmez");

  r = await a.post(`/admin/bilet-turleri/${tt.id}`, { ...base, earlyPrice: tt.price - 1, earlyQuota: tt.sold + 50 }, from);
  await tt.reload();
  assert.equal(tt.earlyPrice, base.price - 1);
  assert.match(r.text, /50 erken kuşak kaldı/);
});

test("kapıda kamerayla QR okuma: sayfa, kütüphane ve kamera izni", async () => {
  const a = await h.loggedIn("admin");
  const r = await a.req("/admin/bilet-kontrol");
  assert.match(r.text, /data-qr-start/);
  assert.match(r.text, /<script src="\/vendor\/jsqr\/jsQR\.js"><\/script>/);
  assert.match(r.text, /<script src="\/static\/js\/qr-scanner\.js"><\/script>/);
  assert.match(r.headers.get("permissions-policy"), /camera=\(self\)/, "kamera yalnızca kendi sitemizde açılabilir");

  const lib = await a.req("/vendor/jsqr/jsQR.js");
  assert.equal(lib.status, 200);
  assert.match(lib.headers.get("content-type"), /javascript/);
  assert.equal((await a.req("/static/js/qr-scanner.js")).status, 200);

  // QR'ın içeriği (BILETHANE:sipariş:bilet) kontrol sayfasına yazılınca bilet bulunur
  const { Ticket, Order } = h.models();
  const t = await Ticket.findOne({ where: { status: "valid", checkedInAt: null }, include: [Order] });
  const res = await a.req(`/admin/bilet-kontrol?kod=${encodeURIComponent(`BILETHANE:${t.Order.code}:${t.code}`)}&kamera=1`);
  assert.match(res.text, /GEÇERLİ|KULLANILMIŞ/);
});
