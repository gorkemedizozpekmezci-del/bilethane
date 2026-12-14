// Geliştirici aracı ("Alt + tıklama ile kodda göster") testleri.
// Sunucu gerektirmez: şablonlara dosya:satır bilgisi ekleyen annotate() fonksiyonunu ve
// eklenen bilginin sayfanın çıktısını bozmadığını doğrudan sınar.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ejs = require("ejs");
const { annotate, enabled } = require("../helpers/dev-inspector");

const ROOT = path.join(__dirname, "..");

test("etiketlere doğru dosya ve satır numarası eklenir", () => {
  const src = "<div class=\"a\">\n  <p>Merhaba</p>\n\n  <button>Tıkla</button>\n</div>";
  const out = annotate(src, "views/x.ejs");
  assert.match(out, /<div data-bh-src="views\/x\.ejs:1" class="a">/);
  assert.match(out, /<p data-bh-src="views\/x\.ejs:2">/);
  assert.match(out, /<button data-bh-src="views\/x\.ejs:4">/);
  assert.doesNotMatch(out, /<\/div data-bh-src/, "kapanış etiketlerine eklenmez");
});

test("EJS kodu, tırnak içi değerler ve script içeriği bozulmaz", () => {
  const src = [
    "<% if (a < b) { %><span><%= '<b>' %></span><% } %>",
    "<a title=\"x <i>y</i>\" href='/<%= slug %>'>git</a>",
    "<script>if (1 < 2) { document.body.innerHTML = '<div>'; }</script>",
    "<%# yorum <p> %><em>son</em>",
  ].join("\n");
  const out = annotate(src, "v.ejs");
  assert.ok(out.includes("<% if (a < b) { %>"), "EJS kodu aynen kalır");
  assert.ok(out.includes("<%= '<b>' %>"), "EJS içindeki HTML'e dokunulmaz");
  assert.ok(out.includes('title="x <i>y</i>"'), "tırnak içindeki metne dokunulmaz");
  assert.ok(out.includes("innerHTML = '<div>'"), "script içeriğine dokunulmaz");
  assert.ok(out.includes("<%# yorum <p> %>"));
  assert.match(out, /<span data-bh-src="v\.ejs:1">/);
  assert.match(out, /<a data-bh-src="v\.ejs:2" title=/);
  assert.match(out, /<em data-bh-src="v\.ejs:4">/, "çok satırlı içerikten sonra satır sayısı doğru");
  assert.ok(!/<script data-bh-src/.test(out), "script etiketine eklenmez");
});

test("projedeki tüm şablonlar etiket eklendikten sonra hatasız derlenir", () => {
  const files = [];
  (function walk(dir) {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) walk(p);
      else if (f.name.endsWith(".ejs")) files.push(p);
    }
  })(path.join(ROOT, "views"));
  assert.ok(files.length > 30);
  for (const file of files) {
    const rel = path.relative(ROOT, file).split(path.sep).join("/");
    const original = fs.readFileSync(file, "utf8");
    const out = annotate(original, rel);
    assert.doesNotThrow(() => ejs.compile(out, { filename: file }), rel);
    // Etiket dışındaki her şey aynı kalmalı: eklenen öznitelikler çıkarılınca dosya birebir eski haline döner
    assert.equal(out.replace(/ data-bh-src="[^"]*"/g, ""), original, rel);
  }
});

test("üretimde ve testlerde kapalı, DEV_INSPECTOR=0 ile kapatılabilir", () => {
  const saved = { env: process.env.NODE_ENV, flag: process.env.DEV_INSPECTOR };
  try {
    delete process.env.DEV_INSPECTOR;
    process.env.NODE_ENV = "production";
    assert.equal(enabled(), false);
    process.env.NODE_ENV = "test";
    assert.equal(enabled(), false);
    delete process.env.NODE_ENV;
    assert.equal(enabled(), true);
    process.env.DEV_INSPECTOR = "0";
    assert.equal(enabled(), false);
  } finally {
    if (saved.env === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = saved.env;
    if (saved.flag === undefined) delete process.env.DEV_INSPECTOR; else process.env.DEV_INSPECTOR = saved.flag;
  }
});
