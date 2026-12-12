// Yönetim ve içerik testleri: ileri tarihli duyurular, robots.txt / sitemap lastmod, duyuru sayfalama ve filtre,
// galeri çoklu yükleme + düzenleme, editör rolü yetki tablosu, çevrimiçi üye listesi, kullanıcı engelleme,
// şifremi unuttum akışı, üyenin kendi sorusunu silmesi
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");

before(h.startServer);
after(h.stopServer);

const EDITOR = ["editor@bilethane.test", "Editor123!"];
const SCHEDULED = "Yılbaşı gecesi sürpriz etkinlik duyurusu";
const cards = (html) => (html.match(/class="card bh-news-card/g) || []).length;

const register = async (name, email, password = "Test12345") => {
  const c = h.client();
  const r = await c.req("/kayit", { method: "POST", form: { _csrf: await c.token("/kayit"), name, email, password, password2: password } });
  assert.equal(r.status, 302, `${email} kaydı`);
  return c;
};

// Çok parçalı (multipart) form gönderimi: dosyalar [{ field, name, type, data }]
async function multipart(c, url, fields, files) {
  const boundary = "----bh" + Math.random().toString(16).slice(2);
  const parts = [];
  for (const [k, v] of Object.entries(fields)) parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  for (const f of files) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${f.field}"; filename="${f.name}"\r\nContent-Type: ${f.type}\r\n\r\n`));
    parts.push(f.data, Buffer.from("\r\n"));
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  const cookie = Object.entries(c.jar).map(([k, v]) => `${k}=${v}`).join("; ");
  const res = await fetch(h.BASE + url, { method: "POST", headers: { Cookie: cookie, "Content-Type": `multipart/form-data; boundary=${boundary}` }, body: Buffer.concat(parts), redirect: "manual" });
  await res.arrayBuffer(); // oturum kaydı bitsin
  return res;
}
// 1x1 piksel PNG
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

test("ileri tarihli duyuru: ziyaretçi göremez, yönetici ve editör önizleyebilir", async () => {
  const { News } = h.models();
  const item = await News.findOne({ where: { title: SCHEDULED } });
  assert.ok(new Date(item.publishedAt) > new Date(), "örnek veride planlanmış duyuru var");
  const g = h.client();
  assert.doesNotMatch((await g.req("/haberler")).text, new RegExp(SCHEDULED));
  assert.doesNotMatch((await g.req("/")).text, new RegExp(SCHEDULED));
  assert.doesNotMatch((await g.req("/site-haritasi")).text, new RegExp(SCHEDULED));
  assert.doesNotMatch((await g.req("/sitemap.xml")).text, new RegExp(`/haber/${item.slug}<`));
  assert.equal((await g.req(`/haber/${item.slug}`)).status, 404);
  assert.equal((await (await h.loggedIn("user")).req(`/haber/${item.slug}`)).status, 404, "üye de göremez");
  for (const c of [await h.loggedIn("admin"), await (async () => { const e = h.client(); await e.login(...EDITOR); return e; })()]) {
    const r = await c.req(`/haber/${item.slug}`);
    assert.equal(r.status, 200);
    assert.match(r.text, /Önizleme/);
  }
  assert.match((await (await h.loggedIn("admin")).req("/admin/haberler")).text, /Planlandı/);
});

test("robots.txt ve sitemap.xml lastmod", async () => {
  const g = h.client();
  const r = await g.req("/robots.txt");
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type"), /text\/plain/);
  for (const p of ["/admin", "/api", "/odeme", "/profil"]) assert.match(r.text, new RegExp(`Disallow: ${p}\\b`));
  assert.match(r.text, /Sitemap: http:\/\/127\.0\.0\.1:\d+\/sitemap\.xml/);
  const xml = (await g.req("/sitemap.xml")).text;
  assert.match(xml, /<url><loc>[^<]+\/etkinlik\/[^<]+<\/loc><lastmod>\d{4}-\d{2}-\d{2}<\/lastmod><priority>/);
  assert.match(xml, /<priority>0\.8<\/priority>/);
});

test("duyurular: sayfalama (9'ar) ve duyuru/haber filtresi", async () => {
  const { News } = h.models();
  const past = new Date(Date.now() - 3600 * 1000);
  for (let i = 1; i <= 12; i++) {
    await News.create({ title: `Sayfalama denemesi ${i}`, summary: "x", body: "x", isAnnouncement: i % 2 === 0, publishedAt: past });
  }
  const { Op } = require("sequelize");
  const visible = await News.count({ where: { publishedAt: { [Op.lte]: new Date() } } });
  const g = h.client();
  const p1 = await g.req("/haberler");
  assert.equal(cards(p1.text), 9);
  assert.match(p1.text, new RegExp(`${visible} kayıt · sayfa 1 / ${Math.ceil(visible / 9)}`));
  assert.match(p1.text, /href="\/haberler\?sayfa=2"/);
  const last = Math.ceil(visible / 9);
  assert.equal(cards((await g.req(`/haberler?sayfa=${last}`)).text), visible - (last - 1) * 9);
  assert.equal(cards((await g.req("/haberler?sayfa=999")).text), visible - (last - 1) * 9, "aşırı sayfa son sayfaya sabitlenir");
  assert.equal((await g.req("/haberler?sayfa=abc")).status, 200);

  const ann = await News.count({ where: { isAnnouncement: true, publishedAt: { [Op.lte]: new Date() } } });
  const d = (await g.req("/haberler?tur=duyuru")).text;
  assert.match(d, new RegExp(`${ann} kayıt`));
  assert.doesNotMatch(d, /badge bh-badge-navy me-1">Haber/);
  const n = (await g.req("/haberler?tur=haber")).text;
  assert.doesNotMatch(n, /badge bh-pill me-1">Duyuru/);
  assert.match((await g.req("/haberler?tur=duyuru&sayfa=2")).text, /href="\/haberler\?tur=duyuru"/, "filtre sayfa bağlantılarında korunur");
});

test("galeri: çoklu yükleme, en fazla 10 resim, başlık ve etkinlik düzenleme", async () => {
  const { GalleryImage, Event } = h.models();
  const a = await h.loggedIn("admin");
  const t = await a.token("/admin/galeri");
  const before = await GalleryImage.count();
  const res = await multipart(a, `/admin/galeri?_csrf=${t}`, { title: "Toplu", eventId: "" }, [1, 2, 3].map((i) => ({ field: "images", name: `kare-${i}.png`, type: "image/png", data: PNG })));
  assert.equal(res.status, 302);
  assert.equal(await GalleryImage.count(), before + 3);
  assert.ok(await GalleryImage.findOne({ where: { title: "Toplu (3)" } }));
  assert.match((await a.req("/admin/galeri")).text, /3 resim galeriye eklendi/);

  // Başlıksız yüklemede dosya adı başlık olur
  await multipart(a, `/admin/galeri?_csrf=${t}`, {}, [{ field: "images", name: "sahne_arkasi.png", type: "image/png", data: PNG }]);
  assert.ok(await GalleryImage.findOne({ where: { title: "sahne arkasi" } }));

  // 11 resim: reddedilir, hiçbiri kaydedilmez
  const count = await GalleryImage.count();
  await multipart(a, `/admin/galeri?_csrf=${t}`, {}, Array.from({ length: 11 }, (_, i) => ({ field: "images", name: `f${i}.png`, type: "image/png", data: PNG })));
  assert.equal(await GalleryImage.count(), count);
  assert.match((await a.req("/admin/galeri")).text, /en fazla 10 resim/);

  // Düzenleme
  const img = await GalleryImage.findOne({ where: { title: "Toplu (1)" } });
  const ev = await Event.findOne();
  await a.post(`/admin/galeri/${img.id}`, { title: "Yeni başlık", eventId: ev.id }, "/admin/galeri");
  await img.reload();
  assert.equal(img.title, "Yeni başlık");
  assert.equal(img.eventId, ev.id);
  await a.post(`/admin/galeri/${img.id}`, { title: "Genel kare", eventId: "" }, "/admin/galeri");
  assert.equal((await img.reload()).eventId, null);
  // Üye düzenleyemez
  const u = await h.loggedIn("user");
  assert.equal((await u.req(`/admin/galeri/${img.id}`, { method: "POST", form: { _csrf: await u.token("/"), title: "hack" } })).status, 403);
});

test("editör rolü: içerik sayfalarına girer, satış/kullanıcı sayfalarına giremez", async () => {
  const e = h.client();
  const r = await e.login(...EDITOR);
  assert.equal(r.location, "/admin");
  assert.equal((await e.req("/admin")).location, "/admin/haberler", "editör genel bakış yerine duyurulara yönlenir");
  for (const p of ["/admin/haberler", "/admin/haberler/yeni", "/admin/galeri", "/admin/sorular", "/admin/degerlendirmeler", "/admin/bilet-kontrol"]) {
    assert.equal((await e.req(p)).status, 200, p);
  }
  for (const p of ["/admin/etkinlikler", "/admin/etkinlikler/yeni", "/admin/kategoriler", "/admin/kuponlar", "/admin/siparisler", "/admin/siparisler.csv", "/admin/kullanicilar", "/admin/bulten", "/admin/bulten.csv", "/admin/e-postalar"]) {
    assert.equal((await e.req(p)).status, 403, p);
  }
  const side = (await e.req("/admin/haberler")).text;
  assert.doesNotMatch(side, /href="\/admin\/kullanicilar"/, "menüde yalnızca yetkili sayfalar");
  assert.match(side, /href="\/admin\/galeri"/);
  // Rol değiştiremez, bilet alamaz
  const { User } = h.models();
  const demo = await User.findOne({ where: { email: h.ACCOUNTS.user[0] } });
  assert.equal((await e.req(`/admin/kullanicilar/${demo.id}/rol`, { method: "POST", form: { _csrf: await e.token("/admin/haberler"), role: "admin" } })).status, 403);
  assert.equal((await demo.reload()).role, "user");
  const ev = (await e.req("/etkinlik/kahkaha-maratonu-4-komedyen-tek-gece")).text;
  assert.match(ev, /Yönetici ve editör hesaplarıyla bilet satın alınamaz/);
  // Duyuru ekleyebilir
  const t = await e.token("/admin/haberler/yeni");
  const res = await multipart(e, `/admin/haberler?_csrf=${t}`, { title: "Editörden duyuru", summary: "Kısa özet", body: "Duyuru metni burada.", isAnnouncement: "1" }, []);
  assert.equal(res.status, 302);
  assert.ok(await h.models().News.findOne({ where: { title: "Editörden duyuru" } }));
});

test("yönetici: rolü editör yapabilir; genel bakışta çevrimiçi üyeler listelenir", async () => {
  const c = await register("Çevrimiçi Deneme", "cevrimici@ornek.test");
  await c.req("/");
  const a = await h.loggedIn("admin");
  const dash = (await a.req("/admin")).text;
  assert.match(dash, /Şu an çevrimiçi/);
  assert.match(dash, /Çevrimiçi Deneme/);
  assert.match(dash, /cevrimici@ornek\.test/);
  const { User } = h.models();
  const u = await User.findOne({ where: { email: "cevrimici@ornek.test" } });
  await a.post(`/admin/kullanicilar/${u.id}/rol`, { role: "editor" }, "/admin/kullanicilar");
  assert.equal((await u.reload()).role, "editor");
  assert.equal((await c.req("/admin/galeri")).status, 200, "yeni editör içerik sayfasına girer");
  await a.post(`/admin/kullanicilar/${u.id}/rol`, { role: "superadmin" }, "/admin/kullanicilar");
  assert.equal((await u.reload()).role, "editor", "geçersiz rol kabul edilmez");
});

test("kullanıcı engelleme: açık oturum düşer, giriş yapılamaz; engel kaldırılınca girebilir", async () => {
  const c = await register("Engel Deneme", "engel@ornek.test");
  assert.equal((await c.req("/profil")).status, 200);
  const { User } = h.models();
  const u = await User.findOne({ where: { email: "engel@ornek.test" } });
  const a = await h.loggedIn("admin");
  await a.post(`/admin/kullanicilar/${u.id}/engelle`, { reason: "Kurallara aykırı kullanım" }, "/admin/kullanicilar");
  assert.ok((await u.reload()).bannedAt);
  assert.equal(u.banReason, "Kurallara aykırı kullanım");

  const kicked = await c.req("/profil");
  assert.equal(kicked.status, 302, "engellenen kullanıcının açık oturumu düşer");
  assert.match(kicked.location, /^\/giris/);
  assert.match((await c.req("/")).text, /Hesabınız yönetici tarafından engellendi/);

  const c2 = h.client();
  const login = await c2.login("engel@ornek.test", "Test12345");
  assert.equal(login.status, 403);
  assert.match(login.text, /engellendi.*Kurallara aykırı kullanım/s);

  // Engelli listesi filtresi
  const list = (await a.req("/admin/kullanicilar?durum=engelli")).text;
  assert.match(list, /engel@ornek\.test/);
  assert.doesNotMatch(list, /uye@bilethane\.test/);

  // Yönetici ve kendisi engellenemez
  const admin = await User.findOne({ where: { email: h.ACCOUNTS.admin[0] } });
  await a.post(`/admin/kullanicilar/${admin.id}/engelle`, {}, "/admin/kullanicilar");
  assert.equal((await admin.reload()).bannedAt, null);

  // Engeli kaldır
  await a.post(`/admin/kullanicilar/${u.id}/engeli-kaldir`, {}, "/admin/kullanicilar");
  assert.equal((await u.reload()).bannedAt, null);
  assert.equal((await h.client().login("engel@ornek.test", "Test12345")).status, 302);

  // Üye ve editör başkasını engelleyemez
  const e = h.client();
  await e.login(...EDITOR);
  assert.equal((await e.req(`/admin/kullanicilar/${u.id}/engelle`, { method: "POST", form: { _csrf: await e.token("/admin/haberler") } })).status, 403);
});

test("şifremi unuttum: tek kullanımlık, 1 saatlik bağlantı; e-postanın kayıtlı olup olmadığı belli olmaz", async () => {
  await register("Sifre Deneme", "sifre@ornek.test", "EskiSifre1");
  const { EmailOutbox, PasswordReset, User } = h.models();
  const ip = { "X-Forwarded-For": "203.0.113.50" };
  const ask = async (email) => {
    const c = h.client();
    return c.req("/sifremi-unuttum", { method: "POST", form: { _csrf: await c.token("/sifremi-unuttum"), email }, headers: ip });
  };
  assert.match((await h.client().req("/giris")).text, /href="\/sifremi-unuttum"/);
  const unknown = await ask("yok-boyle-biri@ornek.test");
  const known = await ask("sifre@ornek.test");
  assert.equal(unknown.status, 200);
  assert.equal(known.status, 200);
  const msg = (t) => t.match(/<div class="alert alert-success[\s\S]*?<\/div>/)[0];
  assert.equal(msg(unknown.text), msg(known.text), "iki yanıt aynı");

  const mails = await EmailOutbox.findAll({ where: { to: "sifre@ornek.test" } });
  assert.equal(mails.length, 1);
  assert.equal(await EmailOutbox.count({ where: { to: "yok-boyle-biri@ornek.test" } }), 0);
  const token = mails[0].body.match(/\/sifre-sifirla\/([A-Za-z0-9_-]+)/)[1];
  const user = await User.findOne({ where: { email: "sifre@ornek.test" } });
  const row = await PasswordReset.findOne({ where: { userId: user.id } });
  assert.notEqual(row.tokenHash, token, "veritabanında token'ın kendisi değil özeti saklanır");
  assert.ok(new Date(row.expiresAt) - Date.now() <= 3600 * 1000 + 5000);

  const c = h.client();
  assert.equal((await c.req(`/sifre-sifirla/${token}`)).status, 200);
  const t = await c.token(`/sifre-sifirla/${token}`);
  const bad = await c.req(`/sifre-sifirla/${token}`, { method: "POST", form: { _csrf: t, password: "YeniSifre1", password2: "Farkli12" } });
  assert.equal(bad.status, 422);
  const ok = await c.req(`/sifre-sifirla/${token}`, { method: "POST", form: { _csrf: t, password: "YeniSifre1", password2: "YeniSifre1" } });
  assert.equal(ok.location, "/giris");
  assert.equal((await h.client().login("sifre@ornek.test", "EskiSifre1")).status, 401, "eski şifre artık geçersiz");
  assert.equal((await h.client().login("sifre@ornek.test", "YeniSifre1")).status, 302);

  assert.equal((await h.client().req(`/sifre-sifirla/${token}`)).status, 410, "bağlantı ikinci kez kullanılamaz");
  assert.equal((await h.client().req("/sifre-sifirla/uydurma-token-uydurma-token-123")).status, 410);
  await row.reload();
  assert.ok(row.usedAt);

  // Süresi dolmuş bağlantı
  await ask("sifre@ornek.test");
  const t2 = (await EmailOutbox.findAll({ where: { to: "sifre@ornek.test" }, order: [["id", "DESC"]] }))[0].body.match(/\/sifre-sifirla\/([A-Za-z0-9_-]+)/)[1];
  await PasswordReset.update({ expiresAt: new Date(Date.now() - 1000) }, { where: { userId: user.id, usedAt: null } });
  assert.equal((await h.client().req(`/sifre-sifirla/${t2}`)).status, 410);

  // Saatte 5 istek sınırı (bu IP'den 3 istek yapıldı)
  await ask("a@ornek.test");
  await ask("b@ornek.test");
  assert.equal((await ask("c@ornek.test")).status, 429);

  // Yönetici giden e-postaları görür, editör göremez
  assert.match((await (await h.loggedIn("admin")).req("/admin/e-postalar")).text, /BiletHane şifre sıfırlama/);
});

test("soru-cevap: üye kendi sorusunu silebilir, başkasınınkini silemez", async () => {
  const { Question } = h.models();
  const u = await h.loggedIn("user");
  await u.post("/soru", { body: "Bu soruyu birazdan sileceğim, deneme amaçlı." }, "/soru-cevap");
  const mine = await Question.findOne({ where: { body: "Bu soruyu birazdan sileceğim, deneme amaçlı." } });
  const page = (await u.req("/soru-cevap")).text;
  assert.match(page, new RegExp(`action="/soru/${mine.id}/sil"`));

  const other = await register("Başka Üye", "baska@ornek.test");
  const r = await other.req(`/soru/${mine.id}/sil`, { method: "POST", form: { _csrf: await other.token("/soru-cevap") } });
  assert.equal(r.status, 404);
  assert.ok(await Question.findByPk(mine.id), "başkasının sorusu silinmez");
  assert.doesNotMatch((await other.req("/soru-cevap")).text, new RegExp(`action="/soru/${mine.id}/sil"`));

  const g = h.client();
  const gr = await g.req(`/soru/${mine.id}/sil`, { method: "POST", form: { _csrf: await g.token("/soru-cevap") } });
  assert.match(gr.location, /^\/giris/);

  await u.post(`/soru/${mine.id}/sil`, {}, "/soru-cevap");
  assert.equal(await Question.findByPk(mine.id), null);
});
