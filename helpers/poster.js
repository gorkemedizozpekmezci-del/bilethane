// Örnek veriler için düz renkli, bilet görünümlü SVG afiş üretir (gerçek fotoğraf yerine).
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[c]));

// Rengi koyulaştırır/açar: amount -1..1 (negatif = koyu)
function shade(hex, amount) {
  const n = parseInt(hex.replace("#", ""), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const target = amount < 0 ? 0 : 255;
    return Math.round(c + (target - c) * Math.abs(amount));
  });
  return `#${ch.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

function wrap(text, max) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = "";
  for (const w of words) {
    if ((line + " " + w).trim().length > max && line) {
      lines.push(line);
      line = w;
    } else line = (line + " " + w).trim();
  }
  if (line) lines.push(line);
  return lines.slice(0, 3);
}

// color: ana renk. Afiş: düz zemin + sağda koçan (bilet koçanı) + büyük başlık.
function poster({ title, subtitle = "", label = "", color, width = 800, height = 450 }) {
  const dark = shade(color, -0.35);
  const light = shade(color, 0.85);
  const stubW = Math.round(width * 0.16);
  const stubX = width - stubW;
  const lines = wrap(title, 20);
  const fontSize = lines.length > 2 ? 44 : 52;
  const lineH = fontSize * 1.08;
  const startY = height / 2 - ((lines.length - 1) * lineH) / 2 + fontSize * 0.2;
  const titleSvg = lines
    .map((l, i) => `<text x="48" y="${Math.round(startY + i * lineH)}" font-size="${fontSize}" font-weight="900" fill="#ffffff">${esc(l)}</text>`)
    .join("");
  // Koçan üzerindeki delik çizgisi
  const holes = [];
  for (let y = 18; y < height; y += 22) holes.push(`<circle cx="${stubX}" cy="${y}" r="4" fill="${dark}"/>`);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
<rect width="${width}" height="${height}" fill="${color}"/>
<rect x="0" y="${height - 10}" width="${stubX}" height="10" fill="${dark}"/>
<rect x="${stubX}" y="0" width="${stubW}" height="${height}" fill="${dark}"/>
${holes.join("")}
<g font-family="Arial Black, Segoe UI Black, Segoe UI, Helvetica, Arial, sans-serif">
${label ? `<text x="48" y="64" font-size="16" font-weight="700" fill="${light}" letter-spacing="3">${esc(label.toUpperCase())}</text><rect x="48" y="76" width="44" height="4" fill="#ffffff"/>` : ""}
${titleSvg}
${subtitle ? `<text x="48" y="${height - 38}" font-size="19" font-weight="600" fill="${light}">${esc(subtitle)}</text>` : ""}
<text transform="translate(${stubX + stubW / 2 + 7} ${height / 2}) rotate(-90)" text-anchor="middle" font-size="18" font-weight="700" fill="${light}" letter-spacing="4">BİLETHANE</text>
</g></svg>`;
}

module.exports = { poster, shade };
