// Numaralı koltuk düzeni: sıralar harfle (A, B, C...), koltuklar sayıyla (1, 2, 3...) adlandırılır. Ör: "C12"
const ROW_NAMES = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const MAX_ROWS = ROW_NAMES.length;
const MAX_COLS = 40;

const isSeated = (tt) => Boolean(tt && tt.seatRows && tt.seatCols);

// Koltuk düzeni: [{ row: "A", seats: ["A1", "A2", ...] }, ...]
function layout(tt) {
  const rows = [];
  for (let r = 0; r < tt.seatRows; r++) {
    const name = ROW_NAMES[r];
    const seats = [];
    for (let c = 1; c <= tt.seatCols; c++) seats.push(`${name}${c}`);
    rows.push({ row: name, seats });
  }
  return rows;
}

function isValidSeat(tt, label) {
  const m = /^([A-Z])(\d{1,2})$/.exec(String(label || ""));
  if (!m) return false;
  const row = ROW_NAMES.indexOf(m[1]);
  const col = Number(m[2]);
  return row >= 0 && row < tt.seatRows && col >= 1 && col <= tt.seatCols;
}

// i. bilete otomatik koltuk atama (örnek veri için): soldan sağa, önden arkaya
function nthSeat(tt, i) {
  const row = Math.floor(i / tt.seatCols);
  return `${ROW_NAMES[row]}${(i % tt.seatCols) + 1}`;
}

module.exports = { ROW_NAMES, MAX_ROWS, MAX_COLS, isSeated, layout, isValidSeat, nthSeat };
