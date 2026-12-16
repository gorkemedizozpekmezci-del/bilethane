// Görselleri internetteki adreslerinden (link) ekleme testleri:
// örnek verilerin linkli olması, etkinlik/duyuru/galeriye link ile görsel ekleme, tehlikeli adreslerin reddedilmesi
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");

before(h.startServer);
after(h.stopServer);

const PHOTO = "https://images.unsplash.com/photo-1470229722913-7c0e2dbbafd3?auto=format&fit=crop&w=1200&q=80";

// Çok parçalı form (dosyasız da olabilir), CSRF token adreste
async function multipart(c, url, fields) {
  const boundary = "----bh" + Math.random().toString(16).slice(2);
  const body = Object.entries(fields)
    .map(([k, v]) => `--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`)
    .join("") + `--${boundary}--\r\n`;
  const cookie = Object.entries(c.jar).map(([k, v]) => `${k}=${v}`).join("; ");
  const res = await fetch(h.BASE + url, { method: "POST", headers: { Cookie: cookie, "Content-Type": `multipart/form-data; boundary=${boundary}` }, body, redirect: "manual" });
  const text = await res.text();
  return { status: res.status, location: res.headers.get("location"), text };
}

const eventFields = (extra = {}) => ({
  title: "Link Görselli Konser", categoryId: "1", summary: "Özet", description: "Açıklama metni",
  venue: "Deneme Sahnesi", city: "İzmir", startsAt: "2027-06-10T21:00", saleStartsAt: "2027-01-10T10:00",
  published: "on", ...extra,
});

test("örnek verilerdeki etkinlik ve galeri görselleri internetteki adreslerinden gelir", async () => {
  const { Event, GalleryImage } = h.models();
  const events = await Event.findAll();
  assert.ok(events.length > 5);
  for (const e of events) assert.match(e.image, /^https:\/\/images\.unsplash\.com\/photo-/, e.title);
  for (const g of await GalleryImage.findAll()) assert.match(g.filename, /^https:\/\//, g.title);
  const page = await h.client().req(`/etkinlik/${events[0].slug}`);
  assert.ok(page.text.includes(events[0].image.replace(/&/g, "&amp;")), "sayfa görseli linkten gösterir");
  assert.match(page.headers.get("content-security-policy"), /img-src 'self' data: https: http:/);
});

test("yönetici etkinliğe görsel adresi (link) verebilir; tehlikeli adres reddedilir", async () => {
  const { Event } = h.models();
  const a = await h.loggedIn("admin");
  const t = await a.token("/admin/etkinlikler/yeni");

  const bad = await multipart(a, `/admin/etkinlikler?_csrf=${t}`, eventFields({ imageUrl: "javascript:alert(1)" }));
  assert.equal(bad.status, 422);
  assert.match(bad.text, /Görsel adresi http:\/\/ veya https:\/\//);
  assert.equal(await Event.count({ where: { title: "Link Görselli Konser" } }), 0);
  const quoted = await multipart(a, `/admin/etkinlikler?_csrf=${t}`, eventFields({ imageUrl: "https://x.test/a.png') ; background:url('y" }));
  assert.equal(quoted.status, 422, "CSS url() içinden kaçabilecek adres reddedilir");

  const ok = await multipart(a, `/admin/etkinlikler?_csrf=${t}`, eventFields({ imageUrl: PHOTO }));
  assert.equal(ok.status, 302);
  const ev = await Event.findOne({ where: { title: "Link Görselli Konser" } });
  assert.equal(ev.image, PHOTO);

  // Düzenleme formunda adres görünür; başka bir adresle değiştirilebilir
  const form = await a.req(`/admin/etkinlikler/${ev.id}/duzenle`);
  assert.ok(form.text.includes(`value="${PHOTO.replace(/&/g, "&amp;")}"`));
  const other = "https://images.unsplash.com/photo-1522778119026-d647f0596c20?w=800";
  const t2 = await a.token(`/admin/etkinlikler/${ev.id}/duzenle`);
  await multipart(a, `/admin/etkinlikler/${ev.id}?_csrf=${t2}`, eventFields({ imageUrl: other }));
  assert.equal((await ev.reload()).image, other);
});

test("duyuruya ve galeriye görsel adresiyle (link) ekleme", async () => {
  const { News, GalleryImage } = h.models();
  const a = await h.loggedIn("admin");
  const t = await a.token("/admin/galeri");

  await multipart(a, `/admin/haberler?_csrf=${t}`, { title: "Linkli duyuru", summary: "x", body: "Duyuru metni burada.", isAnnouncement: "on", imageUrl: PHOTO });
  assert.equal((await News.findOne({ where: { title: "Linkli duyuru" } })).image, PHOTO);

  const before = await GalleryImage.count();
  const r = await multipart(a, `/admin/galeri?_csrf=${t}`, { title: "Linkten", eventId: "", imageUrls: `${PHOTO}\nhttps://images.unsplash.com/photo-1501386761578-eac5c94b800a?w=800\n` });
  assert.equal(r.status, 302);
  assert.equal(await GalleryImage.count(), before + 2);
  assert.ok(await GalleryImage.findOne({ where: { title: "Linkten (1)", filename: PHOTO } }));

  const bad = await multipart(a, `/admin/galeri?_csrf=${t}`, { imageUrls: "ftp://kotu.test/a.png" });
  assert.equal(bad.status, 302);
  assert.equal(await GalleryImage.count(), before + 2, "geçersiz adres eklenmez");
  assert.match((await a.req("/admin/galeri")).text, /Görsel adresi http:\/\/ veya https:\/\//);

  const empty = await multipart(a, `/admin/galeri?_csrf=${t}`, { title: "boş" });
  assert.equal(empty.status, 302);
  assert.match((await a.req("/admin/galeri")).text, /en az bir resim seçin veya bir görsel adresi girin/);
});
