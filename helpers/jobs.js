// Zamanlanmış işler: sunucu açıkken her dakika çalışır.
// - Satış alarmı: satış başlayınca alarm kuran üyelere bildirim
// - Hatırlatma: etkinliğe 24 saatten az kalınca bilet sahiplerine bildirim
// - Bekleme listesi: süresi dolan bilet ayırmalarını sıradakine aktarma
const { Op } = require("sequelize");
const { SaleAlert, Event, User, Order, Ticket } = require("../model");
const { notify } = require("./notify");
const { dateLong } = require("./format");

const INTERVAL_MS = 60 * 1000;

// Satışı başlayan etkinlikler için alarmları gönder
async function sendSaleAlerts(now = new Date()) {
  const alerts = await SaleAlert.findAll({ where: { notifiedAt: null }, include: [Event, { model: User, attributes: ["id", "role"] }] });
  let sent = 0;
  for (const a of alerts) {
    const e = a.Event;
    if (new Date(e.startsAt) <= now) { await a.update({ notifiedAt: now }); continue; }
    const vipOpen = a.User.role === "vip" && e.presaleStartsAt && new Date(e.presaleStartsAt) <= now;
    const generalOpen = new Date(e.saleStartsAt) <= now;
    if (!vipOpen && !generalOpen) continue;
    await notify(a.User.id, {
      type: "sale",
      title: `Satış başladı: ${e.title}`,
      body: generalOpen ? "Biletler artık satışta. Tükenmeden yerinizi alın!" : "VIP ön satış başladı; genel satıştan önce biletinizi alabilirsiniz.",
      link: `/etkinlik/${e.slug}`,
    });
    await a.update({ notifiedAt: now });
    sent++;
  }
  return sent;
}

// Etkinliğe 24 saatten az kalan siparişler için hatırlatma (sipariş sahibine ve hediye bilet sahiplerine)
async function sendReminders(now = new Date()) {
  const soon = new Date(now.getTime() + 24 * 3600 * 1000);
  const orders = await Order.findAll({
    where: { status: "paid", remindedAt: null },
    include: [{ model: Event, where: { startsAt: { [Op.gt]: now, [Op.lte]: soon } } }, { model: Ticket, attributes: ["id", "holderId", "status", "code"] }],
  });
  for (const o of orders) {
    const valid = o.Tickets.filter((t) => t.status === "valid");
    const own = valid.filter((t) => !t.holderId).length;
    if (own) {
      await notify(o.userId, {
        type: "reminder",
        title: `Yarın: ${o.Event.title}`,
        body: `${dateLong(o.Event.startsAt)} · ${o.Event.venue}. ${own} biletiniz hazır; girişte QR kodunu göstermeniz yeterli.`,
        link: `/biletlerim/${o.code}`,
      });
    }
    for (const t of valid.filter((x) => x.holderId)) {
      await notify(t.holderId, {
        type: "reminder",
        title: `Yarın: ${o.Event.title}`,
        body: `${dateLong(o.Event.startsAt)} · ${o.Event.venue}. Size hediye edilen bilet hazır.`,
        link: `/bilet/${t.code}`,
      });
    }
    await o.update({ remindedAt: now });
  }
  return orders.length;
}

async function runAll() {
  await sendSaleAlerts();
  await sendReminders();
  await require("./waitlist").expireOffers();
}

let running = false;
function start() {
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runAll();
    } catch (err) {
      console.error("Zamanlanmış iş hatası:", err.message);
    } finally {
      running = false;
    }
  };
  setTimeout(tick, 3000);
  setInterval(tick, INTERVAL_MS).unref();
}

module.exports = { start, runAll, sendSaleAlerts, sendReminders };
