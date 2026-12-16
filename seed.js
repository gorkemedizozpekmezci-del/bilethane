// Örnek veri yükleyici: npm run seed
// DİKKAT: Veritabanını sıfırlar ve örnek verilerle yeniden doldurur.
//
// Demo hesaplar (yalnızca yerel geliştirme/test içindir):
//   Yönetici : admin@bilethane.test / Admin123!
//   Üye      : uye@bilethane.test   / Uye12345
//   VIP Üye  : vip@bilethane.test   / Vip12345
//   Editör   : editor@bilethane.test / Editor123!  (yalnızca içerik: duyuru, galeri, soru-cevap, değerlendirme, bilet kontrolü)
const fs = require("fs");
const path = require("path");
const bcrypt = require("bcryptjs");
const {
  sequelize, User, Category, Event, TicketType, Coupon, Order, Ticket, News, GalleryImage, Question, Counter,
  Favorite, Review, SaleAlert, Notification, Subscriber, WaitlistEntry,
} = require("./model");
const { makeCode, PER_EVENT_LIMIT, GROUP_MIN, GROUP_RATE, POINT_EVERY_TL, linePrices } = require("./helpers/sale");
const seatHelper = require("./helpers/seats");

// Mekan koordinatları (harita için, yaklaşık) ve numaralı koltuklu salonlar (sıra x koltuk)
const COORDS = {
  konser: [41.0745, 28.7656], derbi: [41.0394, 29.0069], talk: [40.9906, 29.027], standup: [39.9113, 32.8085],
  hamlet: [38.4237, 27.1428], festival: [40.1067, 29.1253], basket: [39.942, 32.834], akustik: [38.4291, 27.143],
  soylesi: [39.8687, 32.7494], yazsonu: [36.8841, 30.7056],
};
const SEATING = {
  talk: { "Normal": [10, 12], "Ön Sıra + Meet & Greet": [2, 10] },
  hamlet: { "Parter": [20, 20], "Balkon": [10, 20] },
};

const SEED_DIR = path.join(__dirname, "public", "uploads", "seed");
const now = new Date();
const at = (days, hour = 20, minute = 0) => {
  const d = new Date(now);
  d.setDate(d.getDate() + days);
  d.setHours(hour, minute, 0, 0);
  return d;
};
const hoursAgo = (h) => new Date(now.getTime() - h * 3600 * 1000);

// Tekrarlanabilir rastgele sayılar
let seedState = 42;
const rand = () => {
  seedState = (seedState * 1664525 + 1013904223) >>> 0;
  return seedState / 4294967296;
};
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const between = (a, b) => a + Math.floor(rand() * (b - a + 1));

// Görseller internetteki adreslerinden (link) çekilir: Unsplash'in ücretsiz kullanılabilen fotoğrafları.
// Veritabanına yalnızca adres yazılır; sayfa görseli doğrudan bu adresten gösterir.
const photo = (id, w = 1200) => `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=${w}&q=80`;
const EVENT_PHOTOS = {
  konser: photo("1470229722913-7c0e2dbbafd3"), // büyük sahne ve kalabalık
  derbi: photo("1522778119026-d647f0596c20"), // stadyum
  talk: photo("1585699324551-f6c309eedeca"), // stüdyo sahnesi ve seyirci
  standup: photo("1527224857830-43a7acc85260"), // "LAUGH" neon yazı
  hamlet: photo("1503095396549-807759245b35"), // tiyatro perdesi
  festival: photo("1492684223066-81342ee5ff30"), // konfeti ve kalabalık
  basket: photo("1504450758481-7338eba7524a"), // basketbol salonu
  akustik: photo("1510915361894-db8b60106cb1"), // akustik gitar
  soylesi: photo("1540575467063-178a50c2df87"), // konferans salonu
  yazsonu: photo("1429962714451-bb934ecdc4ec"), // açık hava konseri, gün batımı
};

async function resetDatabase() {
  const isSqlite = sequelize.getDialect() === "sqlite";
  await sequelize.query(isSqlite ? "PRAGMA foreign_keys = OFF" : "SET FOREIGN_KEY_CHECKS = 0");
  await sequelize.getQueryInterface().dropTable("Sessions").catch(() => {});
  await sequelize.sync({ force: true });
  await require("./middleware/session").store.sync(); // oturum tablosu (eski oturumlar silinir)
  await sequelize.query(isSqlite ? "PRAGMA foreign_keys = ON" : "SET FOREIGN_KEY_CHECKS = 1");
}

async function main() {
  await require("./config/db").ensureDatabase();
  await resetDatabase();
  fs.rmSync(SEED_DIR, { recursive: true, force: true });
  fs.mkdirSync(SEED_DIR, { recursive: true });
  await Counter.create({ name: "visitors", value: 0 });

  // ---------------- Kullanıcılar ----------------
  const hash = (p) => bcrypt.hash(p, 10);
  const admin = await User.create({ name: "Site Yöneticisi", email: "admin@bilethane.test", passwordHash: await hash("Admin123!"), role: "admin" });
  const demoUser = await User.create({ name: "Deniz Yılmaz", email: "uye@bilethane.test", passwordHash: await hash("Uye12345"), role: "user" });
  const demoVip = await User.create({ name: "Ece Kaya", email: "vip@bilethane.test", passwordHash: await hash("Vip12345"), role: "vip", vipSince: at(-120) });
  await User.create({ name: "İçerik Editörü", email: "editor@bilethane.test", passwordHash: await hash("Editor123!"), role: "editor" });

  const firstNames = ["Ahmet", "Ayşe", "Mehmet", "Zeynep", "Mustafa", "Elif", "Emre", "Selin", "Can", "Merve", "Burak", "İrem", "Kerem", "Defne", "Oğuz", "Ceren", "Barış", "Gizem", "Tolga", "Sude", "Umut", "Buse", "Serkan", "Nazlı", "Kaan", "Ebru", "Onur", "Melis", "Hakan", "Pelin"];
  const lastNames = ["Demir", "Şahin", "Çelik", "Yıldız", "Aydın", "Öztürk", "Arslan", "Doğan", "Kılıç", "Aslan", "Koç", "Kurt", "Özdemir", "Polat", "Erdem"];
  const fakePassword = await hash(makeCode(16)); // örnek kullanıcılarla giriş yapılmaz
  const fakeUsers = [];
  for (let i = 0; i < firstNames.length; i++) {
    fakeUsers.push(await User.create({
      name: `${firstNames[i]} ${pick(lastNames)}`,
      email: `ornek${i + 1}@ornek.test`,
      passwordHash: fakePassword,
      role: i % 3 === 0 ? "vip" : "user",
      vipSince: i % 3 === 0 ? at(-between(10, 300)) : null,
    }));
  }
  const members = fakeUsers;
  const vips = fakeUsers.filter((u) => u.role === "vip");

  // ---------------- Kategoriler ----------------
  const catData = [
    { name: "Konser", icon: "music-note-beamed", color: "#cf4520" },
    { name: "Maç", icon: "trophy", color: "#1b2a4e" },
    { name: "Talk Show", icon: "mic", color: "#3f5c9a" },
    { name: "Stand-up", icon: "emoji-laughing", color: "#2e4377" },
    { name: "Tiyatro", icon: "mask", color: "#7e2a14" },
    { name: "Festival", icon: "stars", color: "#a8361a" },
  ];
  const cats = {};
  for (let i = 0; i < catData.length; i++) {
    const c = catData[i];
    cats[c.name] = await Category.create({ name: c.name, icon: c.icon, color: c.color, sortOrder: i + 1 });
  }

  // ---------------- Etkinlikler ----------------
  const eventData = [
    {
      key: "konser", cat: "Konser", title: "Yıldızlar Altında Büyük Konser", featured: true,
      venue: "Olimpiyat Stadyumu", city: "İstanbul", startsAt: at(25, 21), presaleStartsAt: hoursAgo(26), saleStartsAt: at(3, 10),
      summary: "Kuzey Yıldızı Orkestrası ve Deniz Ay, 20.000 kişilik dev konserde ilk kez aynı sahnede.",
      description: "Yılın en çok beklenen açık hava konseri! Kuzey Yıldızı Orkestrası ve Deniz Ay, 2,5 saat sürecek özel bir programla sahnede.\n\nToplam 20.000 kişilik kapasitenin 5.000 kişilik bölümü VIP üyelere ayrılmıştır. VIP Alan biletleri sahneye en yakın bölümü, ayrı giriş kapısını ve VIP lounge erişimini kapsar.\n\nKapılar 18:30'da açılır. 7 yaş altı çocuklar etkinliğe alınmaz.",
      types: [
        { name: "Genel Alan", description: "Ayakta, sahne önü genel alan", price: 850, capacity: 15000, earlyPrice: 680, earlyQuota: 300 },
        { name: "VIP Alan", description: "Sahneye en yakın ayrılmış alan, özel giriş ve lounge", price: 2400, capacity: 5000, vipOnly: true },
      ],
    },
    {
      key: "derbi", cat: "Maç", title: "Derbi Gecesi: İstanbul Kartalları – Boğaz Yıldızları", featured: true,
      venue: "Boğaziçi Arena", city: "İstanbul", startsAt: at(12, 20), presaleStartsAt: at(-10, 12), saleStartsAt: at(-7, 12),
      summary: "Sezonun en kritik derbisi. Şampiyonluk yarışında dengeleri değiştirecek 90 dakika.",
      description: "Ligin zirvesindeki iki rakip karşı karşıya! İstanbul Kartalları ile Boğaz Yıldızları arasındaki derbi Boğaziçi Arena'da oynanacak.\n\nVIP Loca biletleri; ikram, kapalı alan ve özel otopark hizmetini içerir ve yalnızca VIP üyelerimize satılmaktadır.\n\nStadyuma girişte kimlik kontrolü yapılacaktır.",
      types: [
        { name: "Kale Arkası", description: "Kuzey ve güney kale arkası tribünleri", price: 450, capacity: 9000 },
        { name: "Maraton Tribünü", description: "Sahayı en iyi gören yan tribün", price: 950, capacity: 6000 },
        { name: "VIP Loca", description: "Kapalı loca, ikram ve özel otopark", price: 4500, capacity: 400, vipOnly: true },
      ],
    },
    {
      key: "talk", cat: "Talk Show", title: "Gece Yarısı Sohbetleri – Canlı Kayıt", featured: true,
      venue: "Kadıköy Sahne", city: "İstanbul", startsAt: at(9, 21, 30), presaleStartsAt: at(-7, 12), saleStartsAt: at(-5, 12),
      summary: "Sevilen talk show programı, sürpriz konuklarla seyirci önünde canlı kaydediliyor.",
      description: "Gece Yarısı Sohbetleri'nin yeni sezon bölümü seyirci önünde kaydediliyor! Sürpriz konuklar, canlı müzik ve bol kahkaha.\n\nÖn Sıra + Meet & Greet biletleriyle program sonrası sunucu ve konuklarla tanışma, fotoğraf çekme imkânı VIP üyelerimize özeldir.\n\nKayıt yaklaşık 2 saat sürer. Salon kapıları kayıt başladıktan sonra açılmaz.",
      types: [
        { name: "Normal", description: "Salon oturma düzeni", price: 400, capacity: 120 },
        { name: "Ön Sıra + Meet & Greet", description: "İlk iki sıra ve program sonrası tanışma", price: 1500, capacity: 20, vipOnly: true },
      ],
      fill: { "Normal": 112, "Ön Sıra + Meet & Greet": 20 },
    },
    {
      key: "standup", cat: "Stand-up", title: "Kahkaha Maratonu: 4 Komedyen Tek Gece",
      venue: "Kongre Merkezi", city: "Ankara", startsAt: at(16, 20, 30), saleStartsAt: at(-14, 12),
      summary: "Dört farklı tarz, dört komedyen, tek gecede unutulmaz bir stand-up maratonu.",
      description: "Türkiye'nin yükselen dört komedyeni aynı gece sahnede! Her biri 25 dakikalık setiyle güldürmeye geliyor.\n\n18 yaş sınırı vardır.",
      types: [
        { name: "Salon", description: "Numaralı koltuk", price: 550, capacity: 1200 },
        { name: "Ön Sıra VIP", description: "İlk üç sıra", price: 1100, capacity: 100, vipOnly: true },
      ],
    },
    {
      key: "hamlet", cat: "Tiyatro", title: "Hamlet – Modern Uyarlama",
      venue: "Ege Sahnesi", city: "İzmir", startsAt: at(20, 20), saleStartsAt: at(-20, 10),
      summary: "Shakespeare'in ölümsüz eseri, çağdaş bir yorumla yeniden sahnede.",
      description: "Klasik metne sadık kalınarak günümüz dünyasına taşınan Hamlet, etkileyici sahne tasarımı ve canlı müzikle seyirciyle buluşuyor.\n\nOyun iki perde, toplam 2 saat 40 dakikadır.",
      types: [
        { name: "Parter", description: "Zemin kat", price: 350, capacity: 400 },
        { name: "Balkon", description: "Üst kat", price: 250, capacity: 200 },
        { name: "Loca (VIP)", description: "Özel loca, ikram dahil", price: 900, capacity: 40, vipOnly: true },
      ],
    },
    {
      key: "festival", cat: "Festival", title: "Kış Ritimleri Festivali",
      venue: "Uludağ Etkinlik Alanı", city: "Bursa", startsAt: at(40, 14), presaleStartsAt: hoursAgo(50), saleStartsAt: hoursAgo(20),
      summary: "Karla kaplı dağda iki gün boyunca elektronik ve alternatif müzik.",
      description: "Kış Ritimleri Festivali'nde 20'den fazla sanatçı iki gün boyunca üç sahnede! Kayak pistlerinin hemen yanındaki festival alanında müzik ve kış bir arada.\n\nVIP Kamp Alanı; ısıtmalı çadır, özel tuvalet ve duş alanı ile ana sahneye yakın seyir terasını içerir.",
      types: [
        { name: "Günlük Giriş", description: "Tek gün festival girişi", price: 700, capacity: 6000, earlyPrice: 550, earlyQuota: 150 },
        { name: "2 Günlük Kombine", description: "İki gün geçerli bileklik", price: 1200, capacity: 3000 },
        { name: "VIP Kamp Alanı", description: "Isıtmalı çadır ve seyir terası", price: 3200, capacity: 500, vipOnly: true },
      ],
    },
    {
      key: "basket", cat: "Maç", title: "Basketbol Kupa Finali: Ankara Kanatları – İzmir Dalgaları",
      venue: "Ankara Spor Salonu", city: "Ankara", startsAt: at(6, 19), saleStartsAt: at(-10, 12),
      summary: "Kupanın sahibi bu akşam belli oluyor.",
      description: "Sezon boyunca rakiplerini geride bırakan iki takım kupa finalinde karşılaşıyor.\n\nVIP Saha Kenarı biletleri yalnızca VIP üyelere satılmaktadır.",
      types: [
        { name: "Üst Tribün", description: "", price: 300, capacity: 5000 },
        { name: "Alt Tribün", description: "", price: 650, capacity: 3000 },
        { name: "VIP Saha Kenarı", description: "Parkeye sıfır koltuk", price: 3000, capacity: 150, vipOnly: true },
      ],
    },
    {
      key: "akustik", cat: "Konser", title: "Akustik Akşamlar: Ece Rüzgar",
      venue: "Açıkhava Tiyatrosu", city: "İzmir", startsAt: at(30, 21), presaleStartsAt: at(2, 12), saleStartsAt: at(5, 12),
      summary: "Ece Rüzgar, sevilen şarkılarını akustik düzenlemelerle seslendiriyor.",
      description: "Yaz akşamlarının vazgeçilmez sesi Ece Rüzgar, bu kez sadece gitar ve yaylılarla sahnede.\n\nVIP ön satış genel satıştan 3 gün önce başlayacaktır.",
      types: [
        { name: "Tribün", description: "Numarasız oturma", price: 600, capacity: 3500, earlyPrice: 450, earlyQuota: 100 },
        { name: "VIP Sahne Önü", description: "Sahne önü masa düzeni", price: 1500, capacity: 800, vipOnly: true },
      ],
    },
    {
      key: "soylesi", cat: "Talk Show", title: "Bilim ve Gelecek Söyleşisi",
      venue: "Bilkent Kültür Merkezi", city: "Ankara", startsAt: at(22, 19), saleStartsAt: hoursAgo(72),
      summary: "Yapay zekâdan uzay keşfine, geleceği şekillendiren sorular üzerine bir söyleşi.",
      description: "Alanında öncü üç bilim insanı, bilimin geleceğini seyircilerin sorularıyla birlikte tartışıyor.",
      types: [
        { name: "Genel", description: "", price: 250, capacity: 800 },
        { name: "VIP Söyleşi Sonrası Tanışma", description: "Konuşmacılarla kokteyl", price: 750, capacity: 50, vipOnly: true },
      ],
    },
    {
      key: "yazsonu", cat: "Konser", title: "Yaz Sonu Konseri",
      venue: "Sahil Amfi", city: "Antalya", startsAt: at(-60, 21), saleStartsAt: at(-100, 12),
      summary: "Sezonun kapanışı deniz kenarında yapıldı.",
      description: "Yaz sezonunu 5.000 kişiyle birlikte kapattık. Fotoğraflar galeride!",
      types: [{ name: "Genel", description: "", price: 500, capacity: 5000 }],
    },
  ];

  const events = {};
  for (const e of eventData) {
    const cat = cats[e.cat];
    const image = EVENT_PHOTOS[e.key];
    const ev = await Event.create({
      title: e.title, categoryId: cat.id, summary: e.summary, description: e.description,
      venue: e.venue, city: e.city, startsAt: e.startsAt, presaleStartsAt: e.presaleStartsAt || null,
      saleStartsAt: e.saleStartsAt, image, featured: !!e.featured, published: true,
      latitude: COORDS[e.key][0], longitude: COORDS[e.key][1],
    });
    ev.types = [];
    for (let i = 0; i < e.types.length; i++) {
      const layout = (SEATING[e.key] || {})[e.types[i].name];
      const extra = layout ? { seatRows: layout[0], seatCols: layout[1], capacity: layout[0] * layout[1] } : {};
      ev.types.push(await TicketType.create({ ...e.types[i], ...extra, vipOnly: !!e.types[i].vipOnly, sortOrder: i, eventId: ev.id }));
    }
    ev.fill = e.fill;
    events[e.key] = ev;
  }

  // ---------------- Kuponlar ----------------
  const coupons = {};
  const couponData = [
    { code: "HOSGELDIN10", description: "Yeni üyelere %10 indirim", discountType: "percent", value: 10, expiresAt: at(90) },
    { code: "VIP25", description: "VIP üyelere özel %25 indirim", discountType: "percent", value: 25, vipOnly: true, expiresAt: at(60) },
    { code: "MAC100", description: "Maç biletlerinde 100 ₺ indirim (min. 500 ₺)", discountType: "fixed", value: 100, categoryId: cats["Maç"].id, minTotal: 500 },
    { code: "FLASH50", description: "İlk 5 kişiye %50 indirim", discountType: "percent", value: 50, usageLimit: 5 },
    { code: "YAZ20", description: "Yaz kampanyası (süresi doldu)", discountType: "percent", value: 20, expiresAt: at(-30) },
  ];
  for (const c of couponData) coupons[c.code] = await Coupon.create({ ...c, active: true });

  // ---------------- Siparişler ----------------
  const ticketsOf = {}; // userId-eventId -> adet
  const seatPools = {}; // ticketTypeId -> karışık boş koltuk listesi
  const takeSeat = (tt) => {
    if (!seatPools[tt.id]) {
      const all = seatHelper.layout(tt).flatMap((r) => r.seats);
      for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; }
      seatPools[tt.id] = all;
    }
    return seatPools[tt.id].pop();
  };
  async function createOrder(user, ev, items, createdAt, coupon = null) {
    const key = `${user.id}-${ev.id}`;
    const count = items.reduce((s, i) => s + i.qty, 0);
    if ((ticketsOf[key] || 0) + count > PER_EVENT_LIMIT[user.role]) return null;
    for (const i of items) if (i.tt.sold + i.qty > i.tt.capacity) return null;

    for (const i of items) i.prices = linePrices(i.tt, i.qty); // erken kuşak varsa ilk biletler düşük fiyattan
    const subtotal = items.reduce((s, i) => s + i.prices.reduce((a, p) => a + p, 0), 0);
    const groupDiscount = count >= GROUP_MIN ? Math.round((subtotal * GROUP_RATE) / 100) : 0;
    const afterGroup = subtotal - groupDiscount;
    let discount = 0;
    if (coupon) discount = coupon.discountType === "percent" ? Math.round((afterGroup * coupon.value) / 100) : Math.min(coupon.value, afterGroup);
    const total = afterGroup - discount;
    const pointsEarned = Math.floor(total / POINT_EVERY_TL);
    const order = await Order.create({
      code: makeCode(8, "BH-"), userId: user.id, eventId: ev.id, subtotal, groupDiscount, discount, total, pointsEarned,
      couponId: coupon ? coupon.id : null, couponCode: coupon ? coupon.code : null, status: "paid",
    });
    const rows = [];
    for (const i of items) {
      const seated = seatHelper.isSeated(i.tt);
      for (let n = 0; n < i.qty; n++) {
        rows.push({ code: makeCode(12), orderId: order.id, ticketTypeId: i.tt.id, price: i.prices[n], seatLabel: seated ? takeSeat(i.tt) : null });
      }
      i.tt.sold += i.qty;
      await i.tt.save();
    }
    await Ticket.bulkCreate(rows);
    user.points += pointsEarned;
    await user.save();
    if (coupon) {
      coupon.usedCount += 1;
      await coupon.save();
    }
    ticketsOf[key] = (ticketsOf[key] || 0) + count;
    // Sipariş tarihini geçmişe al (grafikler için)
    await sequelize.query("UPDATE Orders SET createdAt = ?, updatedAt = ? WHERE id = ?", { replacements: [createdAt, createdAt, order.id] });
    await sequelize.query("UPDATE Tickets SET createdAt = ?, updatedAt = ? WHERE orderId = ?", { replacements: [createdAt, createdAt, order.id] });
    return order;
  }

  // Satış başladıktan sonraki rastgele bir zaman (en fazla 14 gün önce)
  function randomTimeAfter(start) {
    const from = Math.max(new Date(start).getTime(), now.getTime() - 14 * 86400000);
    return new Date(from + rand() * (now.getTime() - 3600000 - from));
  }

  for (const ev of Object.values(events)) {
    const phaseOpen = new Date(ev.presaleStartsAt || ev.saleStartsAt) <= now;
    if (!phaseOpen) continue;
    const generalOpen = new Date(ev.saleStartsAt) <= now;
    const normalTypes = ev.types.filter((t) => !t.vipOnly);
    const vipTypes = ev.types.filter((t) => t.vipOnly);

    if (ev.fill) {
      // Talk show: neredeyse dolu
      for (const tt of ev.types) {
        let guard = 0;
        while (tt.sold < ev.fill[tt.name] && guard++ < 500) {
          const pool = tt.vipOnly ? vips : members;
          const qty = Math.min(between(1, 4), ev.fill[tt.name] - tt.sold);
          await createOrder(pick(pool), ev, [{ tt, qty }], randomTimeAfter(tt.vipOnly ? ev.presaleStartsAt || ev.saleStartsAt : ev.saleStartsAt));
        }
      }
      continue;
    }

    const isPast = new Date(ev.startsAt) < now;
    const orderCount = isPast ? 25 : between(14, 30);
    for (let i = 0; i < orderCount; i++) {
      // Genel satış başlamadıysa (VIP ön satış) yalnızca VIP üyeler alır; VIP'ler genel biletleri de alabilir.
      const buyVip = vipTypes.length && rand() < 0.35;
      const user = buyVip || !generalOpen ? pick(vips) : pick(members);
      const tt = buyVip ? pick(vipTypes) : pick(normalTypes);
      if (!tt) continue;
      const when = isPast ? new Date(ev.startsAt.getTime() - between(2, 30) * 86400000) : randomTimeAfter(user.role === "vip" ? ev.presaleStartsAt || ev.saleStartsAt : ev.saleStartsAt);
      const coupon = !isPast && rand() < 0.15 ? coupons.HOSGELDIN10 : null;
      await createOrder(user, ev, [{ tt, qty: between(1, user.role === "vip" ? 6 : 4) }], when, coupon);
    }
  }

  // Demo hesapların örnek siparişleri
  await createOrder(demoUser, events.derbi, [{ tt: events.derbi.types[1], qty: 2 }], hoursAgo(30), coupons.MAC100);
  await createOrder(demoVip, events.konser, [{ tt: events.konser.types[1], qty: 2 }], hoursAgo(5), coupons.VIP25);
  await createOrder(demoVip, events.hamlet, [{ tt: events.hamlet.types[2], qty: 2 }], hoursAgo(80));

  // Geçmiş etkinliğin biletlerinin çoğu kapıda kullanılmış olsun
  const pastTickets = await Ticket.findAll({ include: [{ model: Order, where: { eventId: events.yazsonu.id }, attributes: [] }] });
  for (const t of pastTickets) {
    if (rand() < 0.9) await t.update({ checkedInAt: new Date(events.yazsonu.startsAt.getTime() - between(10, 90) * 60000) });
  }

  // Bir iptal edilmiş sipariş örneği
  const cancelled = await createOrder(demoUser, events.standup, [{ tt: events.standup.types[0], qty: 2 }], hoursAgo(100));
  if (cancelled) {
    await cancelled.update({ status: "cancelled" });
    await Ticket.update({ status: "cancelled" }, { where: { orderId: cancelled.id } });
    events.standup.types[0].sold -= 2;
    await events.standup.types[0].save();
    demoUser.points = Math.max(0, demoUser.points - cancelled.pointsEarned);
    await demoUser.save();
  }

  // ---------------- Hediye bilet ----------------
  // Bir üye, basketbol finali için aldığı biletlerden birini demo üyeye hediye etmiş olsun
  const giver = fakeUsers.find((u) => u.role === "user" && u.id !== demoUser.id);
  const giftOrder = await createOrder(giver, events.basket, [{ tt: events.basket.types[1], qty: 2 }], hoursAgo(50));
  let giftTicket = null;
  if (giftOrder) {
    giftTicket = await Ticket.findOne({ where: { orderId: giftOrder.id }, order: [["id", "DESC"]] });
    await giftTicket.update({ holderId: demoUser.id, giftedAt: hoursAgo(20) });
  }

  // ---------------- Bekleme listesi ----------------
  // Tükenen "Ön Sıra + Meet & Greet" için sırada bekleyen iki VIP üye (demo VIP hesabı da katılabilir)
  const frontRow = events.talk.types[1];
  if (frontRow.sold >= frontRow.capacity) {
    for (const u of vips.slice(0, 2)) await WaitlistEntry.create({ userId: u.id, ticketTypeId: frontRow.id });
  }

  // ---------------- Favoriler ve satış alarmı ----------------
  const favs = [
    [demoUser, ["konser", "akustik", "festival"]],
    [demoVip, ["talk", "soylesi", "akustik"]],
  ];
  for (const [u, keys] of favs) for (const k of keys) await Favorite.create({ userId: u.id, eventId: events[k].id });
  for (const u of fakeUsers) {
    const k = pick(Object.keys(events));
    await Favorite.findOrCreate({ where: { userId: u.id, eventId: events[k].id } });
  }
  await SaleAlert.create({ userId: demoUser.id, eventId: events.akustik.id });

  // ---------------- Değerlendirmeler (geçmiş etkinlik) ----------------
  const reviewTexts = [
    [5, "Ses sistemi kusursuzdu, gün batımında sahne inanılmazdı!"],
    [5, "Organizasyon çok düzenliydi, girişte hiç sıra beklemedik."],
    [4, "Harika bir geceydi, sadece büfeler biraz kalabalıktı."],
    [5, "Hayatımın en güzel konserlerinden biri. Seneye yine geliriz."],
    [4, "Atmosfer çok iyiydi. Otopark konusunda biraz zorlandık."],
    [3, "Konser güzeldi ama başlangıç 40 dakika gecikti."],
    [5, ""],
    [4, "Deniz kenarında konser fikri çok güzel, ışık şovu muhteşemdi."],
    [5, "Final şarkısında herkes birlikte söyledi, tüylerim diken diken oldu."],
    [4, ""],
  ];
  const pastOrders = await Order.findAll({ where: { eventId: events.yazsonu.id, status: "paid" }, attributes: ["userId"] });
  const reviewers = [...new Set(pastOrders.map((o) => o.userId))].slice(0, reviewTexts.length);
  for (let i = 0; i < reviewers.length; i++) {
    const r = await Review.create({ userId: reviewers[i], eventId: events.yazsonu.id, rating: reviewTexts[i][0], comment: reviewTexts[i][1] });
    await sequelize.query("UPDATE Reviews SET createdAt = ? WHERE id = ?", { replacements: [new Date(events.yazsonu.startsAt.getTime() + between(1, 6) * 86400000), r.id] });
  }

  // ---------------- Bildirimler ----------------
  const derbiOrder = await Order.findOne({ where: { userId: demoUser.id, eventId: events.derbi.id } });
  const notes = [
    [demoUser.id, { type: "info", title: "BiletHane'ye hoş geldiniz!", body: "Etkinlikleri favorilere ekleyin, satış alarmı kurun ve her alışverişte puan kazanın.", link: "/etkinlikler", readAt: hoursAgo(200) }],
    [demoUser.id, { type: "order", title: "Siparişiniz onaylandı: Derbi Gecesi", body: `2 bilet · ${derbiOrder ? derbiOrder.pointsEarned : 0} puan kazandınız`, link: derbiOrder ? `/biletlerim/${derbiOrder.code}` : "/biletlerim", readAt: hoursAgo(29) }],
    [demoVip.id, { type: "sale", title: "Satış başladı: Yıldızlar Altında Büyük Konser", body: "VIP ön satış başladı; genel satıştan önce biletinizi alabilirsiniz.", link: `/etkinlik/${events.konser.slug}` }],
  ];
  if (giftTicket) {
    notes.push([demoUser.id, { type: "gift", title: `${giver.name} size bilet hediye etti!`, body: `${events.basket.title} · ${events.basket.types[1].name}`, link: `/bilet/${giftTicket.code}` }]);
  }
  for (const [userId, n] of notes) await Notification.create({ userId, ...n });

  // ---------------- Bülten aboneleri ----------------
  for (const e of ["abone1@ornek.test", "abone2@ornek.test", "konsersever@ornek.test", "macbileti@ornek.test", "uye@bilethane.test"]) {
    await Subscriber.create({ email: e });
  }

  // ---------------- Duyurular ----------------
  const newsData = [
    {
      key: "vip-onsatis", title: "Yıldızlar Altında Büyük Konser için VIP ön satış başladı", isAnnouncement: true, event: "konser", publishedAt: hoursAgo(25),
      summary: "5.000 kişilik VIP Alan biletleri VIP üyelerimize ayrıldı. Genel satış 3 gün sonra başlıyor.",
      body: "Yılın en büyük konseri için VIP ön satış başladı!\n\n20.000 kişilik kapasitenin 5.000 kişilik VIP Alan bölümü yalnızca VIP üyelerimize ayrıldı. VIP üyeler ön satış süresince Genel Alan biletlerini de herkesten önce satın alabilir.\n\nGenel satış 3 gün sonra saat 10:00'da başlayacak.",
    },
    {
      key: "derbi-satis", title: "Derbi biletleri genel satışta", isAnnouncement: true, event: "derbi", publishedAt: at(-7, 12),
      summary: "İstanbul Kartalları – Boğaz Yıldızları derbisinin biletleri satışa çıktı. MAC100 kuponuyla 100 ₺ indirim!",
      body: "Sezonun en çok beklenen derbisinin biletleri artık herkese açık.\n\nMaç kategorisindeki etkinliklerde 500 ₺ ve üzeri siparişlerde MAC100 kupon koduyla 100 ₺ indirim kazanabilirsiniz. Kupon her üye için bir kez geçerlidir.",
    },
    {
      key: "talk-son", title: "Gece Yarısı Sohbetleri'nde son biletler", isAnnouncement: false, event: "talk", publishedAt: hoursAgo(40),
      summary: "Canlı kayıt için salon neredeyse doldu. Meet & Greet biletlerinde son birkaç yer kaldı.",
      body: "Gece Yarısı Sohbetleri'nin canlı kaydına ilgi beklentilerin üzerinde. Salonda yalnızca birkaç koltuk kaldı.\n\nVIP üyelere özel Ön Sıra + Meet & Greet biletlerinde de son yerler satılıyor.",
    },
    {
      key: "vip-uyelik", title: "VIP üyelikle büyük etkinliklerde ayrılmış alanlar", isAnnouncement: false, event: null, publishedAt: at(-4, 14),
      summary: "Konserlerde VIP alan, maçlarda loca, talk show'larda ön sıra: VIP üyelik avantajları genişledi.",
      body: "BiletHane VIP üyelik programı yenilendi.\n\nVIP üyeler artık büyük konserlerde kendilerine ayrılan alanlardan, maçlarda VIP localardan ve talk show'larda ön sıra + tanışma biletlerinden yararlanabiliyor. Ayrıca ön satışlara erken erişim, etkinlik başına 10 bilet hakkı ve VIP'e özel kuponlar da cabası.",
    },
    {
      // İleri tarihli (planlanmış) duyuru: yayın tarihi gelene kadar ziyaretçiler göremez, yönetim panelinde "Planlandı" görünür
      key: "yilbasi-plan", title: "Yılbaşı gecesi sürpriz etkinlik duyurusu", isAnnouncement: true, event: null, publishedAt: at(10, 12),
      summary: "Yılbaşı için hazırladığımız sürpriz etkinliği çok yakında açıklıyoruz.",
      body: "Bu duyuru planlanmış bir duyurudur; yayın tarihine kadar sitede görünmez.",
    },
    {
      key: "yazsonu-galeri", title: "Yaz Sonu Konseri'nden kareler galeride", isAnnouncement: false, event: "yazsonu", publishedAt: at(-55, 11),
      summary: "Antalya'da 5.000 kişiyle yaptığımız sezon kapanışının fotoğrafları yayında.",
      body: "Yaz sezonunu Sahil Amfi'de unutulmaz bir konserle kapattık. O gecenin en güzel karelerini galerimizde bulabilirsiniz.",
    },
  ];
  for (const n of newsData) {
    const ev = n.event ? events[n.event] : null;
    // Etkinliğe bağlı duyuru o etkinliğin görselini, diğerleri genel bir görseli kullanır (link)
    const NEWS_PHOTOS = { "vip-uyelik": photo("1493225457124-a3eb161ffa5f"), "yilbasi-plan": photo("1506157786151-b8491531f063") };
    const image = ev ? EVENT_PHOTOS[n.event] : NEWS_PHOTOS[n.key] || null;
    await News.create({ title: n.title, summary: n.summary, body: n.body, isAnnouncement: n.isAnnouncement, eventId: ev ? ev.id : null, publishedAt: n.publishedAt, image });
  }

  // ---------------- Galeri ----------------
  const galleryData = [
    { title: "Sahne ışıkları", event: "yazsonu", photo: "1459749411175-04bf5292ceea" },
    { title: "Kalabalığın enerjisi", event: "yazsonu", photo: "1501386761578-eac5c94b800a" },
    { title: "Işık gösterisi", event: "yazsonu", photo: "1540039155733-5bb30b53aa14" },
    { title: "Final şarkısı", event: "yazsonu", photo: "1514525253161-7a46d19cd819" },
    { title: "Maç öncesi saha", event: "derbi", photo: "1574629810360-7efbbe195018" },
    { title: "Kadıköy Sahne mikrofonu", event: "talk", photo: "1516280440614-37939bbacd81" },
    { title: "Ege Sahnesi provası", event: "hamlet", photo: "1507676184212-d03ab07a01bf" },
    { title: "Festival alanı", event: "festival", photo: "1533174072545-7a4b6ad7a6c3" },
  ];
  for (let i = 0; i < galleryData.length; i++) {
    const g = galleryData[i];
    const filename = photo(g.photo, 1000);
    await GalleryImage.create({ title: g.title, filename, eventId: events[g.event].id });
  }

  // ---------------- Soru-Cevap ----------------
  const qa = [
    { user: fakeUsers[2], body: "Bilet satın aldıktan sonra iptal edebilir miyim?", answer: "Evet. Etkinliğe 24 saatten fazla süre varsa Biletlerim sayfasından siparişinizi iptal edebilirsiniz; ücretiniz iade edilir. Kullandığınız kupon da tekrar kullanılabilir hale gelir." },
    { user: fakeUsers[4], body: "Misafir olarak bilet alabilir miyim?", answer: "Misafir olarak tüm etkinlikleri ve bilet fiyatlarını görebilirsiniz. Bilet satın almak ve kupon kullanmak için ücretsiz üye olmanız gerekir." },
    { user: fakeUsers[5], body: "VIP üyeliğin normal üyelikten farkı nedir?", answer: "VIP üyeler; konserlerde ayrılmış VIP alan, maçlarda loca, talk show'larda ön sıra gibi VIP'e özel biletleri alabilir. Ön satışlara erken erişir, etkinlik başına 10 bilet alabilir (normal üyeler 4) ve VIP'e özel kuponları kullanabilir." },
    { user: fakeUsers[7], body: "Kupon kodlarını nerede kullanıyorum?", answer: "Biletlerinizi seçtikten sonra açılan ödeme sayfasında Kupon Kodu alanına kodu yazıp Uygula'ya basmanız yeterli. Her kupon kişi başı bir kez kullanılabilir; bazı kuponlar yalnızca belirli kategorilerde veya yalnızca VIP üyeler için geçerlidir." },
    { user: fakeUsers[8], event: "konser", body: "Kapılar saat kaçta açılıyor?", answer: "Kapılar 18:30'da açılacak. VIP Alan için ayrı giriş kapısı (Kapı 7) kullanılacak." },
    { user: fakeUsers[10], event: "derbi", body: "Stadyuma yiyecek içecek getirebilir miyiz?", answer: "Güvenlik nedeniyle dışarıdan yiyecek ve içecek alınmamaktadır. Stadyum içinde büfeler mevcuttur." },
    { user: fakeUsers[11], event: "talk", body: "Meet & Greet kısmı ne kadar sürüyor?", answer: "Kayıt bittikten sonra yaklaşık 30 dakika sürüyor. Fotoğraf çekilebilir." },
    { user: demoUser, event: "talk", body: "Program sonrası imza günü olacak mı?", answer: null },
    { user: fakeUsers[13], event: "festival", body: "Festival alanına ulaşım için servis var mı?", answer: null },
  ];
  for (const q of qa) {
    await Question.create({
      userId: q.user.id,
      eventId: q.event ? events[q.event].id : null,
      body: q.body,
      answer: q.answer,
      answeredAt: q.answer ? hoursAgo(between(2, 200)) : null,
    });
  }

  const orderCount = await Order.count();
  const ticketCount = await Ticket.count({ where: { status: "valid" } });
  console.log("Örnek veriler yüklendi.");
  console.log(`  ${await User.count()} kullanıcı, ${Object.keys(events).length} etkinlik, ${orderCount} sipariş, ${ticketCount} geçerli bilet`);
  console.log("  Demo hesap bilgileri için README.md dosyasına bakın.");
  void admin;
  await sequelize.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
