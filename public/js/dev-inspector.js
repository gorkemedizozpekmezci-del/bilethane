// Geliştirici yardımcısı: Alt tuşuna basılıyken bir öğenin üzerine gelince hangi dosyanın hangi satırında
// yazıldığı gösterilir; Alt + tıklama o dosyayı VS Code'da o satırda açar.
// Yalnızca geliştirme modunda yüklenir (bkz. helpers/dev-inspector.js). Bilgi, sunucunun her HTML etiketine
// eklediği data-bh-src="views/...ejs:satır" özniteliğinden okunur.
(() => {
  const script = document.currentScript;
  const root = script && script.dataset.root;
  if (!root) return;

  let box = null;
  let label = null;
  let lastTarget = null;
  let used = false;

  function ensureOverlay() {
    if (box) return;
    box = document.createElement("div");
    box.setAttribute("aria-hidden", "true");
    Object.assign(box.style, {
      position: "fixed", zIndex: 2147483646, pointerEvents: "none", display: "none",
      outline: "2px solid #cf4520", background: "rgba(207, 69, 32, 0.08)", borderRadius: "4px",
    });
    label = document.createElement("div");
    label.setAttribute("aria-hidden", "true");
    Object.assign(label.style, {
      position: "fixed", zIndex: 2147483647, pointerEvents: "none", display: "none",
      background: "#1b2a4e", color: "#fff6ea", font: "12px/1.4 Consolas, monospace",
      padding: "4px 8px", borderRadius: "4px", boxShadow: "0 2px 8px rgba(0,0,0,.25)", whiteSpace: "pre",
    });
    document.body.append(box, label);
  }

  const sourceOf = (el) => (el && el.closest ? el.closest("[data-bh-src]") : null);

  function show(target) {
    const el = sourceOf(target);
    if (!el) return hide();
    ensureOverlay();
    const r = el.getBoundingClientRect();
    Object.assign(box.style, { display: "block", left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    const form = el.closest("form");
    const lines = [`${el.dataset.bhSrc}   <${el.tagName.toLowerCase()}>`];
    if (form && form.getAttribute("action")) lines.push(`form: ${(form.getAttribute("method") || "get").toUpperCase()} ${form.getAttribute("action").split("?")[0]}`);
    else if (el.closest("a[href]")) lines.push(`bağlantı: ${el.closest("a[href]").getAttribute("href")}`);
    lines.push("Alt + tık: VS Code'da aç");
    label.textContent = lines.join("\n");
    label.style.display = "block";
    const below = r.bottom + 6 + label.offsetHeight < window.innerHeight;
    label.style.top = `${below ? r.bottom + 6 : Math.max(4, r.top - label.offsetHeight - 6)}px`;
    label.style.left = `${Math.min(Math.max(4, r.left), window.innerWidth - label.offsetWidth - 4)}px`;
  }

  function hide() {
    if (box) box.style.display = "none";
    if (label) label.style.display = "none";
  }

  function openInEditor(el) {
    const value = el.dataset.bhSrc; // "views/site/event.ejs:286"
    const at = value.lastIndexOf(":");
    const file = value.slice(0, at);
    const line = value.slice(at + 1);
    window.location.href = `vscode://file/${root}/${file}:${line}:1`;
  }

  document.addEventListener("mousemove", (e) => {
    lastTarget = e.target;
    if (e.altKey) show(e.target);
    else hide();
  }, { passive: true });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Alt" && lastTarget) show(lastTarget);
  });

  document.addEventListener("keyup", (e) => {
    if (e.key !== "Alt") return;
    hide();
    // Alt bırakılınca tarayıcı menüsü odaklanmasın (yalnızca az önce Alt + tık yapıldıysa)
    if (used) { e.preventDefault(); used = false; }
  });

  // Yakalama (capture) aşamasında dinlenir: bağlantıya gitme, form gönderme, Alt + tıkla indirme gibi
  // varsayılan davranışlar çalışmadan durdurulur.
  document.addEventListener("click", (e) => {
    if (!e.altKey) return;
    const el = sourceOf(e.target);
    if (!el) return;
    e.preventDefault();
    e.stopPropagation();
    used = true;
    hide();
    openInEditor(el);
  }, true);

  window.addEventListener("blur", hide);
  window.addEventListener("scroll", hide, { passive: true });
})();
