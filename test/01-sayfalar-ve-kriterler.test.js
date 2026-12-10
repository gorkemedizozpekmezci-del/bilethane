// Hocanın değerlendirme kriterleri ve herkese açık sayfalar
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");

before(h.startServer);
after(h.stopServer);

const PAGES = [
  "/", "/etkinlikler", "/etkinlikler?gecmis=1", "/kategori/mac", "/takvim", "/haberler", "/galeri", "/soru-cevap",
  "/site-haritasi", "/sitemap.xml", "/vip", "/giris", "/kayit", "/etkinlikler?q=derbi&sehir=%C4%B0stanbul",
];

test("herkese açık sayfalar 200 döner", async () => {
  const g = h.client();
  for (const p of PAGES) {
    const r = await g.req(p);
    assert.equal(r.status, 200, `${p} -> ${r.status}`);
  }
});

test("bilinmeyen sayfa ve etkinlik 404 döner", async () => {
  const g = h.client();
  assert.equal((await g.req("/yok-boyle-bir-sayfa")).status, 404);
  assert.equal((await g.req("/etkinlik/yok-boyle-bir-etkinlik")).status, 404);
});

test("Kriter: Site Map (HTML ve XML)", async () => {
  const g = h.client();
  const html = (await g.req("/site-haritasi")).text;
  assert.match(html, /href="\/etkinlik\/derbi-gecesi/);
  assert.match(html, /href="\/kategori\/konser"/);
  const xml = await g.req("/sitemap.xml");
  assert.match(xml.headers.get("content-type"), /xml/);
  assert.match(xml.text, /<urlset/);
  assert.match(xml.text, /\/etkinlik\/yildizlar-altinda-buyuk-konser/);
  for (const p of ["/takvim", "/etkinlikler?gecmis=1", "/etkinlik/yaz-sonu-konseri"]) {
    assert.ok(html.includes(`href="${p}"`), `HTML site haritasında ${p}`);
  }
  assert.match(xml.text, /\/takvim</);
  assert.match(xml.text, /\/etkinlikler\?gecmis=1</, "XML'de & ve ? doğru kaçışlanmalı");
  const u = await h.loggedIn("user");
  const memberMap = (await u.req("/site-haritasi")).text;
  for (const p of ["/biletlerim", "/favorilerim", "/bildirimler", "/profil"]) assert.ok(memberMap.includes(`href="${p}"`), `üye haritasında ${p}`);
});

test("Kriter: ziyaretçi sayacı — aynı IP 24 saatte bir kez sayılır (F5, yeni oturum, çerez silme artırmaz)", async () => {
  const total = (html) => Number(html.match(/<strong>([\d.]+)<\/strong><span>Toplam ziyaretçi/)[1].replace(/\./g, ""));
  const today = (html) => Number(html.match(/bugün ([\d.]+)<\/span>/)[1].replace(/\./g, ""));
  const ip = (n) => ({ "X-Forwarded-For": `10.0.0.${n}` });
  const a = h.client();
  let r = await a.req("/", { headers: ip(1) }); // ilk ziyaret: sayılır
  const t0 = total(r.text);
  const d0 = today(r.text);
  for (let i = 0; i < 3; i++) {
    r = await a.req("/", { headers: ip(1) }); // F5
    assert.equal(total(r.text), t0, "sayfayı yenilemek sayıyı artırmamalı");
  }
  r = await a.req("/etkinlikler", { headers: ip(1) });
  assert.equal(total(r.text), t0, "başka sayfaya geçmek sayıyı artırmamalı");
  const b = h.client(); // yeni tarayıcı / çerezleri silinmiş, aynı IP
  r = await b.req("/", { headers: ip(1) });
  assert.equal(total(r.text), t0, "aynı IP'den yeni oturum sayıyı artırmamalı");
  await fetch(`${h.BASE}/api/etkinlikler`, { headers: ip(2) }); // API isteği ziyaret sayılmaz
  r = await b.req("/", { headers: ip(2) }); // farklı IP: sayılır
  assert.equal(total(r.text), t0 + 1, "farklı IP bir kez sayılmalı");
  assert.equal(today(r.text), d0 + 1, "günlük sayı da artmalı");
  // Test ortamında 24 saatlik pencere 3 saniyeye kısaltıldı: süre dolunca aynı IP tekrar sayılır
  await new Promise((res) => setTimeout(res, 3300));
  r = await a.req("/", { headers: ip(1) });
  assert.equal(total(r.text), t0 + 2, "süre dolunca aynı IP yeniden sayılmalı");
  const { Visitor } = h.models();
  const rows = await Visitor.findAll({ raw: true });
  assert.ok(rows.length > 0 && rows.every((v) => /^[a-f0-9]{64}$/.test(v.ipHash)), "IP'ler açık değil, SHA-256 özeti olarak saklanmalı");
  assert.ok(!JSON.stringify(rows).includes("10.0.0."), "veritabanında açık IP adresi olmamalı");
});

test("Kriter: ziyaretçi sayacı kuralı — 24 saat dolmadan sayılmaz, dolunca sayılır", () => {
  const { shouldCount } = require("../middleware/counters");
  const DAY = 24 * 60 * 60 * 1000;
  const now = Date.now();
  assert.equal(shouldCount(null, now, DAY), true, "ilk ziyaret");
  assert.equal(shouldCount(new Date(now - 60 * 1000), now, DAY), false, "1 dakika önce");
  assert.equal(shouldCount(new Date(now - 23 * 3600 * 1000), now, DAY), false, "23 saat önce");
  assert.equal(shouldCount(new Date(now - DAY), now, DAY), true, "tam 24 saat sonra");
  assert.equal(shouldCount(new Date(now - 2 * DAY), now, DAY), true, "2 gün sonra");
});

test("Kriter: online kullanıcı sayısı — yenilemek ve çerezsiz istekler sayıyı şişirmez", async () => {
  const online = (html) => Number(html.match(/<strong>([\d.]+)<\/strong>\s*<span>Şu an çevrimiçi/)[1]);
  const c = h.client();
  let r = await c.req("/", { headers: { "X-Forwarded-For": "10.0.1.1" } });
  const n0 = online(r.text);
  for (let i = 0; i < 3; i++) {
    r = await c.req("/", { headers: { "X-Forwarded-For": "10.0.1.1" } });
    assert.equal(online(r.text), n0, "F5 online sayısını artırmamalı");
  }
  for (let i = 0; i < 4; i++) await fetch(h.BASE + "/", { headers: { "X-Forwarded-For": "10.0.1.9" } }); // çerez saklamayan istemci
  r = await c.req("/", { headers: { "X-Forwarded-For": "10.0.1.1" } });
  assert.equal(online(r.text), n0 + 1, "çerezsiz istemci bir kişi sayılmalı");
  const u = await h.loggedIn("user");
  r = await u.req("/");
  assert.match(r.text, /Şu an çevrimiçi \(\d+ üye, \d+ misafir\)/);
});

test("Kriter: duyuru-haber modülü (liste, detay, duyuru/haber ayrımı)", async () => {
  const g = h.client();
  const list = (await g.req("/haberler")).text;
  assert.match(list, />Duyuru</);
  assert.match(list, />Haber</);
  const slug = list.match(/href="\/haber\/([^"]+)"/)[1];
  assert.equal((await g.req(`/haber/${slug}`)).status, 200);
});

test("Kriter: resim galerisi ve etkinliğe göre filtre", async () => {
  const g = h.client();
  const r = (await g.req("/galeri")).text;
  assert.match(r, /data-lightbox/);
  const id = r.match(/href="\/galeri\?etkinlik=(\d+)"/)[1];
  assert.equal((await g.req(`/galeri?etkinlik=${id}`)).status, 200);
});

test("Kriter: slugify — Türkçe karakterli başlıklardan okunabilir adres", async () => {
  const { makeSlug } = require("../helpers/slug");
  assert.equal(makeSlug("Harbiye Açık Hava Konseri – Şükran Günü"), "harbiye-acik-hava-konseri-sukran-gunu");
  assert.equal(makeSlug("İSTANBUL ÇĞÖŞÜI"), "istanbul-cgosui");
  const g = h.client();
  assert.equal((await g.req("/etkinlik/hamlet-modern-uyarlama")).status, 200);
  assert.equal((await g.req("/kategori/talk-show")).status, 200);
});

test("Kriter: soru-cevap (misafir okur, üye sorar)", async () => {
  const g = h.client();
  const page = (await g.req("/soru-cevap")).text;
  assert.match(page, /Genel Sorular/);
  assert.match(page, /Soru sormak için giriş yapmanız gerekir/);
  const u = await h.loggedIn("user");
  const r = await u.post("/soru", { body: "Engelli erişimi için rampa var mı acaba?" }, "/soru-cevap");
  assert.match(r.text, /Sorunuz alındı/);
});

test("Kriter: admin paneli ve yetkilendirme — tüm panel sayfaları yalnızca yöneticiye açık", async () => {
  const pages = ["/admin", "/admin/etkinlikler", "/admin/etkinlikler/yeni", "/admin/etkinlikler/1/duzenle", "/admin/kategoriler",
    "/admin/kuponlar", "/admin/kuponlar/yeni", "/admin/haberler", "/admin/haberler/yeni", "/admin/galeri", "/admin/sorular",
    "/admin/degerlendirmeler", "/admin/kullanicilar", "/admin/siparisler", "/admin/bulten", "/admin/bilet-kontrol"];
  const a = await h.loggedIn("admin");
  const u = await h.loggedIn("user");
  const v = await h.loggedIn("vip");
  const g = h.client();
  for (const p of pages) {
    assert.equal((await a.req(p)).status, 200, `admin ${p}`);
    assert.equal((await u.req(p)).status, 403, `üye ${p}`);
    assert.equal((await v.req(p)).status, 403, `vip ${p}`);
    const guest = await g.req(p);
    assert.equal(guest.location, "/giris", `misafir ${p}`);
  }
});

test("Kriter: tasarım — mobil uyumlu ve tek renk paletinden", async () => {
  const g = h.client();
  const html = (await g.req("/")).text;
  assert.match(html, /name="viewport"/);
  const css = await (await fetch(h.BASE + "/static/css/style.css")).text();
  assert.match(css, /--bh-cream/);
  assert.match(css, /--bh-navy/);
  assert.match(css, /--bh-accent/);
});
