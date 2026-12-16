// Test yardımcıları: her test dosyası kendi sunucusunu AYRI bir test veritabanıyla başlatır.
// Varsayılan: SQLite (data/test.sqlite) -> MySQL kurulu olmasa da testler çalışır.
// MySQL ile test: npm run test:mysql  (bilethane_test veritabanı kullanılır)
// Geliştirme veritabanınıza (bilethane) asla dokunulmaz.
const { spawn, spawnSync } = require("node:child_process");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const PORT = Number(process.env.TEST_PORT) || 3100;
const BASE = `http://127.0.0.1:${PORT}`;

function testEnv() {
  // TRUST_PROXY: testlerde farklı ziyaretçi IP'lerini X-Forwarded-For başlığıyla taklit edebilmek için
  // VISIT_WINDOW_MS: "aynı IP 24 saatte bir sayılır" kuralını 24 saat beklemeden test etmek için (3 saniye)
  // VIEWER_WINDOW_MS: "şu an X kişi bakıyor" sayacında 45 saniye beklememek için (2 saniye)
  // WEATHER_API_URL: testler gerçek hava durumu servisine gitmez (testin kendi sahte servisi yoksa bağlantı kurulamaz)
  const env = {
    ...process.env, PORT: String(PORT), NODE_ENV: "test", TRUST_PROXY: "1", VISIT_WINDOW_MS: "3000", VIEWER_WINDOW_MS: "2000",
    WEATHER_API_URL: process.env.WEATHER_API_URL || "http://127.0.0.1:9/v1/forecast",
  };
  if (process.env.TEST_DB === "mysql") {
    env.DB_DIALECT = "mysql";
    env.DB_NAME = process.env.TEST_DB_NAME || "bilethane_test";
  } else {
    env.DB_DIALECT = "sqlite";
    env.DB_STORAGE = path.join(ROOT, "data", "test.sqlite");
  }
  return env;
}

// Testin kendi süreci de (modellerle doğrudan veri hazırlamak için) aynı test veritabanını kullanır
Object.assign(process.env, testEnv());

let child = null;

function seed() {
  const r = spawnSync(process.execPath, ["seed.js"], { cwd: ROOT, env: testEnv(), encoding: "utf8" });
  if (r.status !== 0) throw new Error(`Örnek veri yüklenemedi:\n${r.stderr || r.stdout}`);
}

async function waitUntilReady(timeoutMs = 60000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(BASE + "/api");
      if (res.ok) return;
    } catch { /* henüz açılmadı */ }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error("Test sunucusu zamanında açılmadı.");
}

async function startServer() {
  seed();
  child = spawn(process.execPath, ["index.js"], { cwd: ROOT, env: testEnv(), stdio: ["ignore", "ignore", "pipe"] });
  let stderr = "";
  child.stderr.on("data", (d) => { stderr += d; });
  child.on("exit", (code) => { if (code && code !== 0 && code !== null) console.error(`Test sunucusu kapandı (${code}):\n${stderr}`); });
  await waitUntilReady();
}

async function stopServer() {
  if (!child) return;
  const exited = new Promise((r) => child.once("exit", r));
  child.kill();
  await exited;
  child = null;
  try {
    await require(path.join(ROOT, "model")).sequelize.close();
  } catch { /* modeller hiç yüklenmemiş olabilir */ }
}

// Çerez saklayan basit HTTP istemcisi (bir tarayıcı oturumu gibi davranır)
function client() {
  const jar = {};
  async function req(p, { method = "GET", form, headers = {}, raw } = {}) {
    const h = { Cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join("; "), ...headers };
    let body;
    if (form) {
      h["Content-Type"] = "application/x-www-form-urlencoded";
      body = new URLSearchParams(form).toString();
    }
    const res = await fetch(BASE + p, { method, headers: h, body, redirect: "manual" });
    for (const c of res.headers.getSetCookie()) {
      const [kv] = c.split(";");
      const i = kv.indexOf("=");
      jar[kv.slice(0, i)] = kv.slice(i + 1);
    }
    if (raw) return { status: res.status, headers: res.headers, buf: Buffer.from(await res.arrayBuffer()) };
    return { status: res.status, location: res.headers.get("location"), headers: res.headers, text: await res.text() };
  }
  const token = async (p = "/") => {
    const m = (await req(p)).text.match(/name="_csrf" value="([^"]+)"/);
    if (!m) throw new Error(`${p} sayfasında CSRF token bulunamadı`);
    return m[1];
  };
  const follow = async (r) => { let x = r; while (x.location) x = await req(x.location); return x; };
  const post = async (p, form = {}, from = "/profil") => follow(await req(p, { method: "POST", form: { _csrf: await token(from), ...form } }));
  const login = async (email, password) => req("/giris", { method: "POST", form: { _csrf: await token("/giris"), email, password } });
  return { req, token, follow, post, login, jar };
}

// Demo hesaplar (seed.js ile oluşturulan yerel test hesapları)
const ACCOUNTS = {
  admin: ["admin@bilethane.test", "Admin123!"],
  user: ["uye@bilethane.test", "Uye12345"],
  vip: ["vip@bilethane.test", "Vip12345"],
};

async function loggedIn(role) {
  const c = client();
  const r = await c.login(...ACCOUNTS[role]);
  if (r.status !== 302) throw new Error(`${role} girişi başarısız (${r.status})`);
  return c;
}

const models = () => require(path.join(ROOT, "model"));

module.exports = { BASE, PORT, startServer, stopServer, client, loggedIn, models, ACCOUNTS, ROOT };
