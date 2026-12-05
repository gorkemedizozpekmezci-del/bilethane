// QR kodlu e-biletlerin PDF çıktısı (her bilet ayrı sayfa). Türkçe karakterler için DejaVu Sans yazı tipi kullanılır.
const path = require("path");
const PDFDocument = require("pdfkit");
const QRCode = require("qrcode");
const { money, dateLong } = require("./format");

const FONT = path.join(__dirname, "..", "node_modules", "dejavu-fonts-ttf", "ttf", "DejaVuSans.ttf");
const FONT_BOLD = path.join(__dirname, "..", "node_modules", "dejavu-fonts-ttf", "ttf", "DejaVuSans-Bold.ttf");
const NAVY = "#1b2a4e";
const CORAL = "#cf4520";
const GOLD = "#e0a526";
const CREAM = "#fff6ea";

// tickets: [{ code, price, seatLabel, TicketType, holderName }], order: Order (Event dahil)
async function ticketsPdf(res, { order, tickets, filename }) {
  const doc = new PDFDocument({ size: "A5", margin: 0, info: { Title: `BiletHane ${order.code}`, Author: "BiletHane" } });
  doc.registerFont("r", FONT);
  doc.registerFont("b", FONT_BOLD);
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  doc.pipe(res);

  const W = doc.page.width;
  const H = doc.page.height;
  const ev = order.Event;

  for (let i = 0; i < tickets.length; i++) {
    const t = tickets[i];
    if (i > 0) doc.addPage();
    const vip = t.TicketType.vipOnly;

    doc.rect(0, 0, W, H).fill(CREAM);
    // Üst bant
    doc.rect(0, 0, W, 110).fill(vip ? GOLD : NAVY);
    doc.fillColor(vip ? NAVY : "#ffffff").font("b").fontSize(11).text("BİLETHANE E-BİLET", 32, 28, { characterSpacing: 2 });
    doc.font("r").fontSize(9).text(`Bilet ${i + 1} / ${tickets.length} · Sipariş ${order.code}`, 32, 46);
    doc.font("b").fontSize(18).text(ev.title, 32, 64, { width: W - 64, height: 44, ellipsis: true });

    // Bilgiler
    let y = 135;
    const row = (label, value) => {
      doc.fillColor("#5a6380").font("r").fontSize(9).text(label.toUpperCase(), 32, y, { characterSpacing: 1 });
      doc.fillColor(NAVY).font("b").fontSize(12).text(value, 32, y + 12, { width: W - 64 });
      y += 40;
    };
    row("Tarih", dateLong(ev.startsAt));
    row("Mekan", `${ev.venue}, ${ev.city}`);
    row("Bilet türü", `${t.TicketType.name}${vip ? " (VIP)" : ""}${t.seatLabel ? ` · Koltuk ${t.seatLabel}` : ""}`);
    row("Bilet sahibi", t.holderName);
    row("Fiyat", money(t.price));

    // Delikli ayırma çizgisi
    y += 4;
    doc.save().moveTo(20, y).lineTo(W - 20, y).dash(5, { space: 5 }).strokeColor("#d9c7ad").stroke().restore();

    // QR kod
    const qr = await QRCode.toBuffer(`BILETHANE:${order.code}:${t.code}`, { margin: 1, width: 360, color: { dark: NAVY, light: "#ffffff" } });
    const size = 150;
    doc.image(qr, (W - size) / 2, y + 18, { width: size, height: size });
    doc.fillColor(NAVY).font("b").fontSize(13).text(t.code, 0, y + 176, { width: W, align: "center", characterSpacing: 3 });
    doc.fillColor("#5a6380").font("r").fontSize(8).text("Girişte bu QR kodu gösterin. Bilet tek kullanımlıktır.", 0, y + 196, { width: W, align: "center" });

    // Alt bant
    doc.rect(0, H - 28, W, 28).fill(CORAL);
    doc.fillColor("#ffffff").font("r").fontSize(8).text("Bu bir ders projesidir; ödeme simülasyondur.", 0, H - 18, { width: W, align: "center" });
  }
  doc.end();
}

module.exports = { ticketsPdf };
