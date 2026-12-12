// Görünümlerde (EJS) kullanılan biçimlendirme yardımcıları
const numberFmt = new Intl.NumberFormat("tr-TR");
const dateLongFmt = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric", month: "long", year: "numeric", weekday: "long", hour: "2-digit", minute: "2-digit",
});
const dateShortFmt = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", year: "numeric" });
const dateTimeFmt = new Intl.DateTimeFormat("tr-TR", {
  day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
});

const money = (n) => `${numberFmt.format(Number(n) || 0)} ₺`;
const num = (n) => numberFmt.format(Number(n) || 0);
const dateLong = (d) => (d ? dateLongFmt.format(new Date(d)) : "");
const dateShort = (d) => (d ? dateShortFmt.format(new Date(d)) : "");
const dateTime = (d) => (d ? dateTimeFmt.format(new Date(d)) : "");
const iso = (d) => (d ? new Date(d).toISOString() : "");

// <input type="datetime-local"> için yerel saat biçimi: 2026-12-20T21:00
function toInputDate(d) {
  if (!d) return "";
  const x = new Date(d);
  if (isNaN(x)) return "";
  const p = (n) => String(n).padStart(2, "0");
  return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}T${p(x.getHours())}:${p(x.getMinutes())}`;
}

const ROLE_LABELS = { guest: "Misafir", user: "Üye", vip: "VIP Üye", editor: "Editör", admin: "Yönetici" };
// Yönetim paneline girebilen roller
const STAFF_ROLES = ["admin", "editor"];
const isStaff = (user) => Boolean(user && STAFF_ROLES.includes(user.role));
const roleLabel = (role) => ROLE_LABELS[role] || role;

module.exports = { money, num, dateLong, dateShort, dateTime, iso, toInputDate, roleLabel, ROLE_LABELS, STAFF_ROLES, isStaff };
