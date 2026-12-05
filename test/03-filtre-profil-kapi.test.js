// Tarih filtreleri, profil sayfası ve kapıda bilet kontrolü
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");

before(h.startServer);
after(h.stopServer);

const countOf = (html) => Number((html.match(/(\d+) etkinlik bulundu/) || [])[1]);
const day = (n) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + n); return d; };
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

test("tarih filtreleri veritabanıyla tutarlı sonuç verir", async () => {
  const { Event } = h.models();
  const now = new Date();
  const events = (await Event.findAll({ where: { published: true } })).filter((e) => e.startsAt > now);
  const expect = (f, t) => events.filter((e) => e.startsAt >= f && e.startsAt < t).length;
  const g = h.client();
  const get = async (qs) => (await g.req(`/etkinlikler?${qs}`)).text;

  assert.equal(countOf(await get("")), events.length, "filtresiz");
  const dow = day(0).getDay();
  const sat = dow === 0 ? day(-1) : day((6 - dow) % 7);
  const cases = { bugun: [day(0), day(1)], yarin: [day(1), day(2)], hafta: [day(0), day(7)], ay: [day(0), day(30)], haftasonu: [sat, new Date(sat.getTime() + 2 * 86400000)] };
  for (const [k, [f, t]] of Object.entries(cases)) {
    const html = await get(`tarih=${k}`);
    assert.equal(countOf(html), expect(f, t), `tarih=${k}`);
    assert.match(html, new RegExp(`value="${k}" selected`));
  }
  assert.equal(countOf(await get(`baslangic=${ymd(day(10))}&bitis=${ymd(day(25))}`)), expect(day(10), day(26)), "özel aralık");
  assert.equal(countOf(await get(`baslangic=${ymd(day(20))}`)), expect(day(20), day(100000)), "yalnızca başlangıç");
  assert.equal(countOf(await get(`bitis=${ymd(day(10))}`)), expect(new Date(0), day(11)), "yalnızca bitiş");
  assert.equal(countOf(await get(`tarih=hafta&baslangic=${ymd(day(20))}`)), expect(day(0), day(7)), "hazır seçenek özel aralığı geçersiz kılar");
  assert.equal(countOf(await get("tarih=xyz&baslangic=abc&bitis=2026-99-99")), events.length, "hatalı değerler yok sayılır");
});

test("profil: misafir erişemez, bilgiler ve şifre güvenli şekilde değişir", async () => {
  assert.equal((await h.client().req("/profil")).location, "/giris");
  const u = await h.loggedIn("user");
  let r = await u.req("/profil");
  assert.match(r.text, /Deniz Yılmaz/);
  assert.match(r.text, /Geçerli bilet/);
  const t = await u.token("/profil");
  const send = (p, form) => u.req(p, { method: "POST", form: { _csrf: t, ...form } });
  r = await send("/profil", { name: "D", email: "uye@bilethane.test" });
  assert.equal(r.status, 422);
  r = await u.follow(await send("/profil", { name: "Deniz Yılmaz Test", email: "uye@bilethane.test" }));
  assert.match(r.text, /Profil bilgileriniz güncellendi/);
  r = await send("/profil", { name: "Deniz Yılmaz", email: "yeni@bilethane.test", currentPassword: "yanlis" });
  assert.match(r.text, /mevcut şifrenizi doğru/);
  r = await send("/profil", { name: "Deniz Yılmaz", email: "vip@bilethane.test", currentPassword: "Uye12345" });
  assert.match(r.text, /başka bir hesapta/);
  r = await send("/profil/sifre", { currentPassword: "yanlis", newPassword: "Yeni12345", newPassword2: "Yeni12345" });
  assert.match(r.text, /Mevcut şifreniz hatalı/);
  r = await send("/profil/sifre", { currentPassword: "Uye12345", newPassword: "Yeni12345", newPassword2: "Farkli123" });
  assert.match(r.text, /eşleşmiyor/);
  r = await u.follow(await send("/profil/sifre", { currentPassword: "Uye12345", newPassword: "Yeni12345", newPassword2: "Yeni12345" }));
  assert.match(r.text, /Şifreniz değiştirildi/);
  assert.equal((await h.client().login("uye@bilethane.test", "Uye12345")).status, 401, "eski şifre çalışmaz");
  assert.equal((await h.client().login("uye@bilethane.test", "Yeni12345")).status, 302, "yeni şifre çalışır");
  // Sonraki testler için şifreyi geri al
  await u.post("/profil/sifre", { currentPassword: "Yeni12345", newPassword: "Uye12345", newPassword2: "Uye12345" }, "/profil");
});

test("kapıda bilet kontrolü: geçerli -> giriş -> ikinci kez reddedilir -> geri alınır", async () => {
  const u = await h.loggedIn("user");
  const a = await h.loggedIn("admin");
  assert.equal((await u.req("/admin/bilet-kontrol")).status, 403);
  const { Order, Ticket } = h.models();
  const order = await Order.findOne({ where: { status: "paid" }, include: [{ model: Ticket, where: { status: "valid", holderId: null, checkedInAt: null } }], order: [["id", "DESC"]] });
  const code = order.Tickets[0].code;

  let r = await a.req(`/admin/bilet-kontrol?kod=${code.toLowerCase()}`);
  assert.match(r.text, /GEÇERLİ/);
  r = await a.req(`/admin/bilet-kontrol?kod=${encodeURIComponent(`BILETHANE:${order.code}:${code}`)}`);
  assert.match(r.text, /GEÇERLİ/, "QR içeriğinin tamamı da kabul edilir");
  r = await a.post(`/admin/bilet-kontrol/${code}/giris`, {}, "/admin/bilet-kontrol");
  assert.match(r.text, /Giriş onaylandı/);
  assert.match(r.text, /KULLANILMIŞ/);
  r = await a.post(`/admin/bilet-kontrol/${code}/giris`, {}, "/admin/bilet-kontrol");
  assert.match(r.text, /daha önce kullanılmış/);
  assert.match((await a.req("/admin/bilet-kontrol")).text, new RegExp(code));
  r = await a.post(`/admin/bilet-kontrol/${code}/geri-al`, {}, "/admin/bilet-kontrol");
  assert.match(r.text, /Giriş geri alındı/);
  assert.match((await a.req("/admin/bilet-kontrol?kod=YOKBOYLEKOD1")).text, /BULUNAMADI/);
  const cancelled = await Ticket.findOne({ where: { status: "cancelled" } });
  r = await a.req(`/admin/bilet-kontrol?kod=${cancelled.code}`);
  assert.match(r.text, /İPTAL EDİLMİŞ/);
  assert.doesNotMatch(r.text, /Girişi Onayla/);
});

test("kapıda kullanılmış bilet içeren sipariş iptal edilemez", async () => {
  const u = await h.loggedIn("user");
  const a = await h.loggedIn("admin");
  const { Order, User, Ticket } = h.models();
  const demo = await User.findOne({ where: { email: "uye@bilethane.test" } });
  const order = await Order.findOne({ where: { userId: demo.id, status: "paid" }, include: [{ model: Ticket, where: { holderId: null } }], order: [["id", "DESC"]] });
  let r = await u.req(`/biletlerim/${order.code}`);
  assert.match(r.text, /Siparişi İptal Et/);
  await a.post(`/admin/bilet-kontrol/${order.Tickets[0].code}/giris`, {}, "/admin/bilet-kontrol");
  r = await u.req(`/biletlerim/${order.code}`);
  assert.match(r.text, /Kullanıldı/);
  assert.doesNotMatch(r.text, /Siparişi İptal Et/);
  r = await u.post(`/biletlerim/${order.code}/iptal`, {}, `/biletlerim/${order.code}`);
  assert.match(r.text, /iptal edilemez/);
});
