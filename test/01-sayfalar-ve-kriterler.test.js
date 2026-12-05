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
});

test("Kriter: ziyaretçi sayacı her yeni oturumda artar, online sayısı gösterilir", async () => {
  const count = async (c) => Number((await c.req("/")).text.match(/<strong>([\d.]+)<\/strong><span>Toplam ziyaretçi/)[1].replace(/\./g, ""));
  const a = h.client();
  const first = await count(a);
  const again = await count(a);
  assert.equal(again, first, "aynı oturum tekrar sayılmamalı");
  const b = h.client();
  assert.equal(await count(b), first + 1, "yeni oturum bir kez sayılmalı");
  assert.match((await b.req("/")).text, /Şu an çevrimiçi/);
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
