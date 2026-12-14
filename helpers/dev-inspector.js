// Geliştirici yardımcısı: "Alt + tıklama ile kodda göster"
//
// Yalnızca geliştirme modunda çalışır (NODE_ENV production veya test değilken; .env'de DEV_INSPECTOR=0 ile kapatılır).
// EJS şablon dosyalarını okurken her HTML etiketine, o etiketin hangi dosyanın hangi satırında yazıldığını ekler:
//   <button class="btn">  ->  <button data-bh-src="views/site/event.ejs:286" class="btn">
// Tarayıcıda public/js/dev-inspector.js, Alt tuşuna basılıyken tıklanan öğenin bu bilgisini okuyup
// vscode://file/... bağlantısıyla VS Code'da o dosyayı o satırda açar.
const path = require("path");
const ejs = require("ejs");

const ROOT = path.join(__dirname, "..");
const VIEWS = path.join(ROOT, "views");
const ATTR = "data-bh-src";

// Bu etiketler sayfada tıklanabilir bir şey değil; etiket eklenmez
const SKIP = new Set(["html", "head", "meta", "link", "title", "script", "style", "base", "noscript", "template"]);

function enabled() {
  if (process.env.DEV_INSPECTOR === "0") return false;
  return !["production", "test"].includes(process.env.NODE_ENV);
}

// Şablon metnindeki HTML etiketlerine dosya:satır bilgisi ekler.
// <% ... %> EJS kodlarına, tırnak içindeki öznitelik değerlerine ve <script>/<style> içeriğine dokunmaz.
function annotate(source, file) {
  let out = "";
  let line = 1;
  let i = 0;
  let state = "text"; // text | tag | raw
  let quote = null; // etiket içindeyken açık tırnak (" veya ')
  let rawTag = null; // script veya style içeriği
  let tagName = null;
  const n = source.length;

  while (i < n) {
    // EJS kodu olduğu gibi geçer (satır sayısını tutarak)
    if (source.startsWith("<%%", i)) { out += "<%%"; i += 3; continue; }
    if (source.startsWith("<%", i)) {
      const end = source.indexOf("%>", i + 2);
      const stop = end === -1 ? n : end + 2;
      const chunk = source.slice(i, stop);
      out += chunk;
      line += chunk.split("\n").length - 1;
      i = stop;
      continue;
    }

    const ch = source[i];

    if (state === "raw") {
      if (ch === "<" && source.slice(i, i + rawTag.length + 2).toLowerCase() === `</${rawTag}`) state = "text";
    } else if (state === "tag") {
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === ">") {
        state = tagName === "script" || tagName === "style" ? "raw" : "text";
        rawTag = tagName;
      }
    } else if (ch === "<") {
      const m = /^<([a-zA-Z][a-zA-Z0-9-]*)/.exec(source.slice(i, i + 40));
      if (m) {
        tagName = m[1].toLowerCase();
        out += m[0];
        i += m[0].length;
        if (!SKIP.has(tagName)) out += ` ${ATTR}="${file}:${line}"`;
        state = "tag";
        quote = null;
        continue;
      }
    }

    out += ch;
    if (ch === "\n") line++;
    i++;
  }
  return out;
}

// Express uygulamasına bağlanır: EJS'nin dosya okuyucusunu sarar ve şablonlara proje klasörünü verir
function install(app) {
  if (!enabled()) return false;
  const readFile = ejs.fileLoader;
  ejs.fileLoader = (filePath) => {
    const source = readFile(filePath).toString();
    const full = path.resolve(filePath);
    if (!full.startsWith(VIEWS + path.sep)) return source;
    return annotate(source, path.relative(ROOT, full).split(path.sep).join("/"));
  };
  // vscode://file/ bağlantısı için projenin tam yolu (yalnızca geliştirmede sayfaya yazılır)
  app.locals.devInspector = { root: ROOT.split(path.sep).join("/") };
  console.log("Geliştirici modu: tarayıcıda Alt + tıklama ile öğenin kodu VS Code'da açılır.");
  return true;
}

module.exports = { install, annotate, enabled, ATTR };
