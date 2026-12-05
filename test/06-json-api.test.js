// JSON API testleri: yanıt biçimi, filtreler, hatalar, giriş ve CSRF gereksinimleri
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");

before(h.startServer);
after(h.stopServer);

const getJson = async (p, c) => {
  const r = c ? await c.req(p, { headers: { Accept: "application/json" } }) : await fetch(h.BASE + p).then(async (x) => ({ status: x.status, headers: x.headers, text: await x.text() }));
  assert.match(r.headers.get("content-type"), /application\/json/, p);
  return { status: r.status, body: JSON.parse(r.text) };
};

test("GET /api uç noktaları listeler", async () => {
  const { status, body } = await getJson("/api");
  assert.equal(status, 200);
  assert.ok(body.endpoints.length >= 6);
});

test("GET /api/kategoriler", async () => {
  const { body } = await getJson("/api/kategoriler");
  assert.ok(Array.isArray(body) && body.length === 6);
  assert.deepEqual(Object.keys(body[0]).sort(), ["color", "icon", "id", "name", "slug", "upcomingEvents", "url"]);
});

test("GET /api/etkinlikler: biçim, arama, kategori, şehir ve limit", async () => {
  let { body } = await getJson("/api/etkinlikler");
  assert.ok(body.count > 0 && body.events.length === body.count);
  const e = body.events[0];
  for (const k of ["id", "title", "slug", "url", "city", "startsAt", "phase", "minPrice", "category"]) assert.ok(k in e, k);
  assert.ok(!("passwordHash" in e) && !JSON.stringify(body).includes("@"), "kişisel veri yok");
  ({ body } = await getJson("/api/etkinlikler?q=derbi"));
  assert.equal(body.count, 1);
  assert.match(body.events[0].title, /Derbi/);
  ({ body } = await getJson("/api/etkinlikler?kategori=mac"));
  assert.ok(body.events.every((x) => x.category.slug === "mac"));
  ({ body } = await getJson(`/api/etkinlikler?sehir=${encodeURIComponent("Ankara")}`));
  assert.ok(body.count > 0 && body.events.every((x) => x.city === "Ankara"));
  ({ body } = await getJson("/api/etkinlikler?limit=2"));
  assert.equal(body.events.length, 2);
  ({ body } = await getJson("/api/etkinlikler?kategori=yok"));
  assert.equal(body.count, 0);
});

test("GET /api/etkinlikler/:slug detay ve 404", async () => {
  const { status, body } = await getJson("/api/etkinlikler/derbi-gecesi-istanbul-kartallari-bogaz-yildizlari");
  assert.equal(status, 200);
  assert.equal(body.ticketTypes.length, 3);
  assert.ok(body.ticketTypes.every((t) => typeof t.available === "number" && t.available <= t.capacity));
  assert.ok(body.ticketTypes.some((t) => t.vipOnly));
  const missing = await getJson("/api/etkinlikler/yok");
  assert.equal(missing.status, 404);
  assert.ok(missing.body.error);
});

test("GET /api/etkinlikler/:slug/koltuklar/:id dolu koltukları veritabanıyla tutarlı verir", async () => {
  const { TicketType, Ticket } = h.models();
  const tt = await TicketType.findOne({ where: { name: "Parter" } });
  const { body } = await getJson(`/api/etkinlikler/hamlet-modern-uyarlama/koltuklar/${tt.id}`);
  assert.equal(body.rows, 20);
  assert.equal(body.cols, 20);
  assert.equal(body.taken.length, await Ticket.count({ where: { ticketTypeId: tt.id, status: "valid" } }));
  const notSeated = await TicketType.findOne({ where: { name: "Loca (VIP)" } });
  assert.equal((await getJson(`/api/etkinlikler/hamlet-modern-uyarlama/koltuklar/${notSeated.id}`)).status, 404);
});

test("GET /api/bildirimler giriş ister", async () => {
  assert.equal((await getJson("/api/bildirimler")).status, 401);
  const u = await h.loggedIn("user");
  const { status, body } = await getJson("/api/bildirimler", u);
  assert.equal(status, 200);
  assert.equal(typeof body.unread, "number");
  assert.ok(Array.isArray(body.items));
});

test("POST /api/favoriler/:id: giriş + üye rolü + X-CSRF-Token başlığı gerekir", async () => {
  assert.equal((await fetch(h.BASE + "/api/favoriler/1", { method: "POST" })).status, 403, "misafir (token yok)");
  const g = h.client();
  const gt = await g.token("/");
  assert.equal((await g.req("/api/favoriler/1", { method: "POST", headers: { "X-CSRF-Token": gt } })).status, 401, "misafir (token var)");
  const a = await h.loggedIn("admin");
  assert.equal((await a.req("/api/favoriler/1", { method: "POST", headers: { "X-CSRF-Token": await a.token("/") } })).status, 403, "yönetici");
  const u = await h.loggedIn("user");
  assert.equal((await u.req("/api/favoriler/1", { method: "POST" })).status, 403, "üye ama token'sız");
  const token = await u.token("/");
  let r = await u.req("/api/favoriler/1", { method: "POST", headers: { "X-CSRF-Token": token } });
  const first = JSON.parse(r.text);
  r = await u.req("/api/favoriler/1", { method: "POST", headers: { "X-CSRF-Token": token } });
  const second = JSON.parse(r.text);
  assert.equal(first.favorite, !second.favorite, "her istek durumu değiştirir");
  assert.equal((await u.req("/api/favoriler/99999", { method: "POST", headers: { "X-CSRF-Token": token } })).status, 404);
});

test("bilinmeyen API adresi JSON 404 döner", async () => {
  const { status, body } = await getJson("/api/boyle-bir-sey-yok");
  assert.equal(status, 404);
  assert.ok(body.error);
});
