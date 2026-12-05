// Ek özellikler: öneriler, favoriler, değerlendirme, bildirimler, zamanlanmış işler, puan, grup indirimi,
// otomatik VIP, hediye, PDF, koltuk seçimi, bekleme listesi, takvim, bülten, CSV, koyu tema
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");

before(h.startServer);
after(h.stopServer);

const freeSeats = (html) => [...html.matchAll(/id="s-([A-Z]\d+)" name="seats\[t\d+\]\[\]" value="[A-Z]\d+" >/g)].map((x) => x[1]);
const section = (html, start, end) => { const s = html.indexOf(start); if (s < 0) return ""; const e = html.indexOf(end, s); return html.slice(s, e > s ? e : undefined); };
const seatForm = (token, eventId, typeId, seats) => {
  const f = new URLSearchParams({ _csrf: token, eventId: String(eventId) });
  for (const s of seats) f.append(`seats[t${typeId}][]`, s);
  return f;
};

let m; let Op; let ev;
before(async () => {
  m = h.models();
  ({ Op } = require("sequelize"));
  ev = (key) => m.Event.findOne({ where: { title: { [Op.like]: `${key}%` } }, include: [m.TicketType] });
});

test("öneriler, en çok satanlar, benzer etkinlikler, harita ve paylaşma", async () => {
  const derbi = await ev("Derbi");
  const g = h.client();
  let r = await g.req("/");
  assert.match(r.text, /Bu Hafta En Çok Satanlar/);
  assert.match(r.text, /bh-rank/);
  assert.doesNotMatch(r.text, /Size Özel Öneriler/, "misafire kişisel öneri yok");
  const u = await h.loggedIn("user");
  const reco = section((await u.req("/")).text, "Size Özel Öneriler", "Bu Hafta En Çok Satanlar");
  assert.match(reco, /bh-reco-reason/);
  assert.ok(!reco.includes(`/etkinlik/${derbi.slug}"`), "bileti alınmış etkinlik önerilmez");
  r = await g.req(`/etkinlik/${derbi.slug}`);
  assert.match(r.text, /Benzer Etkinlikler/);
  assert.match(r.text, /openstreetmap\.org\/export\/embed\.html/);
  assert.match(r.text, /wa\.me\/\?text=/);
  assert.match(r.text, /data-copy=/);
});

test("favoriler: ekle, listele, çıkar; misafir ekleyemez", async () => {
  const derbi = await ev("Derbi");
  const g = h.client();
  const guest = await g.req(`/favori/${derbi.id}`, { method: "POST", form: { _csrf: await g.token("/") } });
  assert.equal(guest.location, "/giris");
  const u = await h.loggedIn("user");
  assert.match((await u.post(`/favori/${derbi.id}`)).text, /favorilerinize eklendi/);
  assert.match((await u.req("/favorilerim")).text, /Derbi Gecesi/);
  assert.match((await u.post(`/favori/${derbi.id}`)).text, /favorilerinizden çıkarıldı/);
});

test("değerlendirme: yalnızca bileti olan, etkinlik bittikten sonra; güncelleme ve yönetici silmesi", async () => {
  const yazsonu = await ev("Yaz Sonu");
  const g = h.client();
  assert.match((await g.req("/etkinlikler?gecmis=1")).text, /Yaz Sonu Konseri/);
  assert.match((await g.req(`/etkinlik/${yazsonu.slug}`)).text, /bh-rating-big/);
  const u = await h.loggedIn("user");
  let r = await u.post(`/etkinlik/${yazsonu.slug}/degerlendir`, { rating: 5, comment: "x" });
  assert.match(r.text, /Yalnızca bu etkinliğe bileti olan/);
  const demo = await m.User.findOne({ where: { email: "uye@bilethane.test" } });
  const order = await m.Order.create({ code: "BH-TESTPAST", userId: demo.id, eventId: yazsonu.id, subtotal: 500, total: 500, status: "paid" });
  await m.Ticket.create({ code: "TESTPASTTKT1", orderId: order.id, ticketTypeId: yazsonu.TicketTypes[0].id, price: 500 });
  assert.match((await u.req(`/etkinlik/${yazsonu.slug}`)).text, /Bu etkinliğe katıldınız/);
  assert.match((await u.post(`/etkinlik/${yazsonu.slug}/degerlendir`, { rating: 7 })).text, /1 ile 5 arasında/);
  r = await u.post(`/etkinlik/${yazsonu.slug}/degerlendir`, { rating: 4, comment: "Test değerlendirmesi güzeldi" });
  assert.match(r.text, /Değerlendirmeniz için teşekkürler/);
  r = await u.post(`/etkinlik/${yazsonu.slug}/degerlendir`, { rating: 2, comment: "Güncellendi" });
  assert.match(r.text, /Değerlendirmeniz güncellendi/);
  assert.equal(await m.Review.count({ where: { userId: demo.id } }), 1, "kişi başı tek değerlendirme");
  const review = await m.Review.findOne({ where: { userId: demo.id } });
  const a = await h.loggedIn("admin");
  assert.match((await a.req("/admin/degerlendirmeler")).text, /Güncellendi/);
  assert.match((await a.post(`/degerlendirme/${review.id}/sil`, {}, "/admin/degerlendirmeler")).text, /Değerlendirme silindi/);
});

test("satış alarmı, bildirimler ve zamanlanmış işler", async () => {
  const jobs = require("../helpers/jobs");
  const akustik = await ev("Akustik");
  const derbi = await ev("Derbi");
  const demo = await m.User.findOne({ where: { email: "uye@bilethane.test" } });
  const u = await h.loggedIn("user");
  assert.match((await u.req(`/etkinlik/${akustik.slug}`)).text, /Alarm kurulu/);
  assert.match((await u.post(`/satis-alarmi/${akustik.id}`)).text, /Satış alarmı kaldırıldı/);
  assert.match((await u.post(`/satis-alarmi/${akustik.id}`)).text, /Alarm kuruldu/);
  assert.match((await u.post(`/satis-alarmi/${derbi.id}`)).text, /zaten başladı/);
  await m.SaleAlert.create({ userId: demo.id, eventId: derbi.id });
  assert.ok((await jobs.sendSaleAlerts()) >= 1);
  assert.ok((await m.SaleAlert.findOne({ where: { userId: demo.id, eventId: derbi.id } })).notifiedAt);
  // Yarın başlayacak bir etkinlik için hatırlatma
  const soon = await m.Event.create({ title: "Test Yarın Etkinliği", categoryId: derbi.categoryId, venue: "Test", city: "İstanbul", startsAt: new Date(Date.now() + 12 * 3600e3), saleStartsAt: new Date(Date.now() - 86400e3) });
  const tt = await m.TicketType.create({ eventId: soon.id, name: "Genel", price: 100, capacity: 10, sold: 1 });
  const order = await m.Order.create({ code: "BH-TESTSOON", userId: demo.id, eventId: soon.id, subtotal: 100, total: 100, status: "paid" });
  await m.Ticket.create({ code: "TESTSOONTKT1", orderId: order.id, ticketTypeId: tt.id, price: 100 });
  await jobs.sendReminders();
  await jobs.sendReminders();
  assert.equal(await m.Notification.count({ where: { userId: demo.id, type: "reminder" } }), 1, "hatırlatma bir kez gönderilir");
  let r = await u.req("/");
  assert.match(r.text, /bh-bell-count">\d/);
  r = await u.req("/bildirimler");
  assert.match(r.text, /Satış başladı/);
  assert.match(r.text, /Yarın: Test Yarın/);
  const note = await m.Notification.findOne({ where: { userId: demo.id, readAt: null } });
  assert.equal((await u.req(`/bildirimler/${note.id}`)).status, 302);
  assert.ok((await note.reload()).readAt, "açılan bildirim okundu sayılır");
  await u.post("/bildirimler/okundu", {}, "/bildirimler");
  assert.equal(await m.Notification.count({ where: { userId: demo.id, readAt: null } }), 0);
  const q = await m.Question.findOne({ where: { userId: demo.id, answer: null } });
  const a = await h.loggedIn("admin");
  await a.post(`/admin/sorular/${q.id}/cevapla`, { answer: "Evet, olacak." }, "/admin/sorular");
  assert.ok(await m.Notification.findOne({ where: { userId: demo.id, type: "answer" } }), "cevaplanan soru bildirimi");
});

test("grup indirimi, sadakat puanı ve iptalde puan iadesi", async () => {
  const soylesi = await ev("Bilim ve Gelecek");
  const demo = await m.User.findOne({ where: { email: "uye@bilethane.test" } });
  const start = demo.points;
  const u = await h.loggedIn("user");
  const genel = soylesi.TicketTypes.find((t) => !t.vipOnly);
  let r = await u.post("/sepet", { eventId: soylesi.id, [`qty[t${genel.id}]`]: 4 }, `/etkinlik/${soylesi.slug}`);
  assert.match(r.text, /Grup indirimi/);
  assert.match(r.text, /−100 ₺/);
  r = await u.post("/odeme/puan", {}, "/odeme");
  const used = Math.min(start, 450);
  assert.match(r.text, new RegExp(`−${used} ₺`));
  r = await u.req("/odeme/onayla", { method: "POST", form: { _csrf: await u.token("/odeme") } });
  const code = r.location.split("/").pop();
  const order = await m.Order.findOne({ where: { code } });
  assert.equal(order.groupDiscount, 100);
  assert.equal(order.pointsUsed, used);
  assert.equal(order.pointsEarned, Math.floor(order.total / 20));
  await demo.reload();
  assert.equal(demo.points, start - used + order.pointsEarned);
  r = await u.post(`/biletlerim/${code}/iptal`, {}, `/biletlerim/${code}`);
  await demo.reload();
  assert.match(r.text, /iptal edildi/);
  assert.equal(demo.points, start, "iptalde harcanan puan iade, kazanılan geri alınır");
});

test("otomatik VIP: toplam harcama 10.000 ₺'yi geçince", async () => {
  const c = h.client();
  await c.req("/kayit", { method: "POST", form: { _csrf: await c.token("/kayit"), name: "Test Alıcı", email: "testalici@ornek.test", password: "Test12345", password2: "Test12345" } });
  let all = "";
  for (const [title, typeName] of [["Derbi", "Maraton"], ["Kış Ritimleri", "2 Günlük"], ["Basketbol", "Alt Tribün"], ["Kahkaha", "Salon"]]) {
    const e = await ev(title);
    const tt = e.TicketTypes.find((x) => x.name.startsWith(typeName));
    await c.post("/sepet", { eventId: e.id, [`qty[t${tt.id}]`]: 4 }, `/etkinlik/${e.slug}`);
    all += (await c.follow(await c.req("/odeme/onayla", { method: "POST", form: { _csrf: await c.token("/odeme") } }))).text;
  }
  const buyer = await m.User.findOne({ where: { email: "testalici@ornek.test" } });
  assert.equal(buyer.role, "vip");
  assert.match(all, /otomatik olarak VIP/);
  assert.ok(await m.Notification.findOne({ where: { userId: buyer.id, type: "vip" } }));
});

test("hediye bilet ve PDF", async () => {
  const derbi = await ev("Derbi");
  const demo = await m.User.findOne({ where: { email: "uye@bilethane.test" } });
  const vipUser = await m.User.findOne({ where: { email: "vip@bilethane.test" } });
  const u = await h.loggedIn("user");
  let r = await u.req("/biletlerim");
  assert.match(r.text, /Size hediye edilen biletler/);
  const giftCode = r.text.match(/href="\/bilet\/([A-Z0-9]{12})"/)[1];
  r = await u.req(`/bilet/${giftCode}`);
  assert.match(r.text, /data:image\/png;base64/);
  let pdf = await u.req(`/bilet/${giftCode}?pdf=1`, { raw: true });
  assert.equal(pdf.headers.get("content-type"), "application/pdf");
  assert.equal(pdf.buf.subarray(0, 4).toString(), "%PDF");
  const order = await m.Order.findOne({ where: { userId: demo.id, eventId: derbi.id, status: "paid" }, include: [m.Ticket] });
  pdf = await u.req(`/biletlerim/${order.code}/pdf`, { raw: true });
  assert.equal(pdf.headers.get("content-type"), "application/pdf");
  const tCode = order.Tickets[0].code;
  const from = `/biletlerim/${order.code}`;
  assert.match((await u.post(`/bilet/${tCode}/hediye`, { email: "yok@ornek.test" }, from)).text, /kayıtlı bir üye bulunamadı/);
  assert.match((await u.post(`/bilet/${tCode}/hediye`, { email: "uye@bilethane.test" }, from)).text, /kendinize hediye/);
  r = await u.post(`/bilet/${tCode}/hediye`, { email: "vip@bilethane.test" }, from);
  assert.match(r.text, /hediye edildi/);
  assert.doesNotMatch(r.text, /Siparişi İptal Et/, "hediye edilmiş bilet içeren sipariş iptal edilemez");
  const v = await h.loggedIn("vip");
  assert.match((await v.req("/biletlerim")).text, /Size hediye edilen biletler/);
  assert.ok(await m.Notification.findOne({ where: { userId: vipUser.id, type: "gift" } }));
  const a = await h.loggedIn("admin");
  assert.match((await a.req(`/admin/bilet-kontrol?kod=${tCode}`)).text, /hediye etti/);
  const vipOrder = await m.Order.findOne({ where: { userId: vipUser.id, status: "paid" }, include: [{ model: m.Ticket, include: [m.TicketType] }] });
  const vipTicket = vipOrder.Tickets.find((x) => x.TicketType.vipOnly && !x.holderId);
  if (vipTicket) {
    r = await v.post(`/bilet/${vipTicket.code}/hediye`, { email: "uye@bilethane.test" }, `/biletlerim/${vipOrder.code}`);
    assert.match(r.text, /yalnızca VIP üyelere hediye/);
  }
});

test("koltuk seçimi: boş/dolu koltuk, geçersiz koltuk, aynı koltuğun ikinci kez satılamaması", async () => {
  const hamlet = await ev("Hamlet");
  const parter = hamlet.TicketTypes.find((x) => x.name === "Parter");
  const u = await h.loggedIn("user");
  let r = await u.req(`/etkinlik/${hamlet.slug}`);
  assert.match(r.text, new RegExp(`/etkinlik/${hamlet.slug}/koltuk/${parter.id}`));
  r = await u.req(`/etkinlik/${hamlet.slug}/koltuk/${parter.id}`);
  const free = freeSeats(r.text);
  assert.equal((r.text.match(/data-taken="1"/g) || []).length, parter.sold, "dolu koltuk sayısı satılanla aynı");
  assert.match((await u.post("/sepet", { eventId: hamlet.id, [`qty[t${parter.id}]`]: 2 }, `/etkinlik/${hamlet.slug}`)).text, /koltuk seçmelisiniz/);
  assert.match((await u.post("/sepet", { eventId: hamlet.id, [`seats[t${parter.id}][]`]: "Z99" }, `/etkinlik/${hamlet.slug}`)).text, /Geçersiz koltuk/);
  r = await u.follow(await u.req("/sepet", { method: "POST", form: seatForm(await u.token(`/etkinlik/${hamlet.slug}`), hamlet.id, parter.id, [free[0], free[1]]) }));
  assert.match(r.text, new RegExp(`Koltuk: ${free[0]}, ${free[1]}`));
  r = await u.req("/odeme/onayla", { method: "POST", form: { _csrf: await u.token("/odeme") } });
  r = await u.req(r.location);
  assert.match(r.text, new RegExp(`Koltuk ${free[0]}`));
  r = await u.follow(await u.req("/sepet", { method: "POST", form: seatForm(await u.token(`/etkinlik/${hamlet.slug}`), hamlet.id, parter.id, [free[0]]) }));
  assert.match(r.text, /az önce satıldı|en fazla 4 bilet/);
  const v = await h.loggedIn("vip");
  r = await v.req(`/etkinlik/${hamlet.slug}/koltuk/${parter.id}`);
  assert.match(r.text, new RegExp(`id="s-${free[0]}" name="seats\\[t${parter.id}\\]\\[\\]" value="${free[0]}" disabled`));
});

test("bekleme listesi: sıra, ayırma, süre dolması, satın alma", async () => {
  const waitlist = require("../helpers/waitlist");
  const talk = await ev("Gece Yarısı");
  const front = talk.TicketTypes.find((x) => x.vipOnly);
  const vipUser = await m.User.findOne({ where: { email: "vip@bilethane.test" } });
  const v = await h.loggedIn("vip");
  let r = await v.req(`/etkinlik/${talk.slug}`);
  assert.match(r.text, /Bekleme listesine katıl/);
  r = await v.post(`/bekleme-listesi/${front.id}`, {}, `/etkinlik/${talk.slug}`);
  assert.match(r.text, /sıranız: 3/);
  const freeOne = async () => {
    const tk = await m.Ticket.findOne({ where: { ticketTypeId: front.id, status: "valid" }, include: [{ model: m.Order, where: { userId: { [Op.ne]: vipUser.id } } }] });
    await tk.update({ status: "cancelled" });
    await m.TicketType.update({ sold: m.sequelize.literal("sold - 1") }, { where: { id: front.id } });
    return waitlist.offerFreed(front.id);
  };
  assert.equal(await freeOne(), 1);
  const first = await m.WaitlistEntry.findOne({ where: { ticketTypeId: front.id }, order: [["createdAt", "ASC"], ["id", "ASC"]] });
  assert.equal(first.status, "offered");
  r = await v.req(`/etkinlik/${talk.slug}`);
  assert.match(r.text, /sıra: 2/);
  assert.ok(!r.text.includes(`/koltuk/${front.id}"`), "başkasına ayrılan bilet satılmaz");
  await first.update({ expiresAt: new Date(Date.now() - 1000) });
  await waitlist.expireOffers();
  assert.equal((await first.reload()).status, "expired");
  assert.equal(await freeOne(), 1);
  r = await v.req(`/etkinlik/${talk.slug}`);
  assert.match(r.text, /Size 1 bilet ayrıldı/);
  r = await v.req(`/etkinlik/${talk.slug}/koltuk/${front.id}`);
  const seats = freeSeats(r.text);
  r = await v.follow(await v.req("/sepet", { method: "POST", form: seatForm(await v.token(`/etkinlik/${talk.slug}`), talk.id, front.id, [seats[0]]) }));
  assert.match(r.text, /Sipariş Özeti/);
  r = await v.req("/odeme/onayla", { method: "POST", form: { _csrf: await v.token("/odeme") } });
  assert.match(r.location || "", /^\/biletlerim\/BH-/);
  assert.equal((await m.WaitlistEntry.findOne({ where: { userId: vipUser.id, ticketTypeId: front.id } })).status, "done");
});

test("takvim, bülten, CSV dışa aktarma ve koyu tema", async () => {
  const g = h.client();
  assert.match((await g.req("/takvim")).text, /bh-cal-event/);
  assert.equal((await g.req("/takvim?ay=2026-13")).status, 200);
  const t = await g.token("/");
  const sub = async (email) => (await g.follow(await g.req("/bulten", { method: "POST", form: { _csrf: t, email } }))).text;
  assert.match(await sub("yeniabone@ornek.test"), /Bültenimize abone oldunuz/);
  assert.match(await sub("yeniabone@ornek.test"), /zaten bültene kayıtlı/);
  assert.match(await sub("gecersiz"), /geçerli bir e-posta/);
  const a = await h.loggedIn("admin");
  const csv = await a.req("/admin/bulten.csv", { raw: true });
  assert.match(csv.headers.get("content-type"), /^text\/csv/);
  assert.equal(csv.buf.subarray(0, 3).toString("hex"), "efbbbf", "Excel için UTF-8 BOM");
  assert.match(csv.buf.toString(), /yeniabone@ornek\.test/);
  assert.match((await a.req("/admin/siparisler.csv", { raw: true })).buf.toString(), /Koltuklar/);
  assert.equal((await (await h.loggedIn("user")).req("/admin/siparisler.csv")).status, 403);
  const css = await (await fetch(h.BASE + "/static/css/style.css")).text();
  assert.match((await g.req("/")).text, /data-theme-toggle/);
  assert.match(css, /\[data-theme="dark"\]/);
});
