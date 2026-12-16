// Etkinlik günü hava durumu: Open-Meteo (https://open-meteo.com) ücretsiz hava tahmini servisi.
// Anahtar (API key) gerektirmez. Sunucu, mekanın enlem/boylamıyla servisten JSON çeker ve
// etkinlik saatine ait tahmini sade bir JSON olarak /api/etkinlikler/:slug/hava adresinden verir.
// Servis en fazla 16 gün ilerisini tahmin eder; daha uzak etkinliklerde "henüz yok" bilgisi döner.
const API_URL = process.env.WEATHER_API_URL || "https://api.open-meteo.com/v1/forecast";
const FORECAST_DAYS = 16;
const CACHE_MS = 30 * 60 * 1000; // aynı tahmin 30 dakika bellekte tutulur, servise her ziyarette gidilmez
const cache = new Map(); // adres -> { at, data }

// WMO hava durumu kodları -> Türkçe açıklama ve Bootstrap ikonu
const CODES = [
  [[0], "Açık", "sun"],
  [[1, 2], "Parçalı bulutlu", "cloud-sun"],
  [[3], "Kapalı", "clouds"],
  [[45, 48], "Sisli", "cloud-fog2"],
  [[51, 53, 55, 56, 57], "Çiseleme", "cloud-drizzle"],
  [[61, 63, 65, 66, 67], "Yağmurlu", "cloud-rain"],
  [[71, 73, 75, 77], "Karlı", "snow"],
  [[80, 81, 82], "Sağanak yağışlı", "cloud-rain-heavy"],
  [[85, 86], "Kar sağanağı", "cloud-snow"],
  [[95, 96, 99], "Gök gürültülü fırtına", "cloud-lightning-rain"],
];
function describe(code) {
  const row = CODES.find(([codes]) => codes.includes(code));
  return row ? { text: row[1], icon: row[2] } : { text: "Bilinmiyor", icon: "question-circle" };
}

const pad = (n) => String(n).padStart(2, "0");
const localDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

async function fetchJson(url) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.data;
  const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`Hava durumu servisi ${res.status} döndü`);
  const data = await res.json();
  cache.set(url, { at: Date.now(), data });
  return data;
}

async function forecastFor(event, now = new Date()) {
  if (event.latitude == null || event.longitude == null) return { available: false, reason: "Mekanın konumu tanımlı değil." };
  const start = new Date(event.startsAt);
  const daysLeft = (start - now) / 864e5;
  if (daysLeft < -0.25) return { available: false, reason: "Etkinlik sona erdi." };
  if (daysLeft > FORECAST_DAYS - 1) {
    const from = new Date(start.getTime() - (FORECAST_DAYS - 1) * 864e5);
    return { available: false, reason: `Hava tahmini etkinliğe ${FORECAST_DAYS} gün kala (${from.toLocaleDateString("tr-TR")}) görünür.` };
  }

  const day = localDay(start);
  const params = new URLSearchParams({
    latitude: event.latitude.toFixed(4),
    longitude: event.longitude.toFixed(4),
    hourly: "temperature_2m,precipitation_probability,weather_code,wind_speed_10m",
    timezone: "Europe/Istanbul",
    start_date: day,
    end_date: day,
  });
  try {
    const data = await fetchJson(`${API_URL}?${params}`);
    const h = data.hourly || {};
    const i = (h.time || []).indexOf(`${day}T${pad(start.getHours())}:00`);
    if (i < 0) return { available: false, reason: "Bu saat için tahmin bulunamadı." };
    const code = h.weather_code[i];
    return {
      available: true,
      time: h.time[i],
      temperature: Math.round(h.temperature_2m[i]),
      precipitationProbability: h.precipitation_probability ? h.precipitation_probability[i] : null,
      windSpeed: h.wind_speed_10m ? Math.round(h.wind_speed_10m[i]) : null,
      code,
      ...describe(code),
      source: "Open-Meteo",
    };
  } catch {
    return { available: false, reason: "Hava durumu şu an alınamadı." };
  }
}

module.exports = { forecastFor, describe, FORECAST_DAYS };
