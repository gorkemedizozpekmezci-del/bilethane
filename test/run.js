// Test çalıştırıcı: npm test (SQLite test veritabanı) veya npm run test:mysql (MySQL test veritabanı)
// Testler Node.js'in kendi test aracıyla (node:test) çalışır; ek paket gerekmez.
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

process.env.TEST_DB = process.argv[2] === "mysql" ? "mysql" : "sqlite";
const dir = __dirname;
const files = fs.readdirSync(dir).filter((f) => f.endsWith(".test.js")).sort().map((f) => path.join(dir, f));
console.log(`BiletHane testleri (${process.env.TEST_DB} test veritabanı) — ${files.length} dosya\n`);
const r = spawnSync(process.execPath, ["--test", "--test-concurrency=1", ...files], { stdio: "inherit", env: process.env });
process.exit(r.status ?? 1);
