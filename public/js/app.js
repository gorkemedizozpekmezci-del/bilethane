// BiletHane - istemci tarafı küçük yardımcılar
(function () {
  // Geri sayım: <div data-countdown="2026-12-20T18:00:00.000Z">
  document.querySelectorAll("[data-countdown]").forEach((el) => {
    const target = new Date(el.dataset.countdown).getTime();
    const set = (sel, v) => { const n = el.querySelector(sel); if (n) n.textContent = v; };
    const tick = () => {
      let diff = Math.max(0, target - Date.now());
      const d = Math.floor(diff / 86400000); diff -= d * 86400000;
      const h = Math.floor(diff / 3600000); diff -= h * 3600000;
      const m = Math.floor(diff / 60000); diff -= m * 60000;
      const s = Math.floor(diff / 1000);
      set("[data-d]", d); set("[data-h]", h); set("[data-m]", m); set("[data-s]", s);
    };
    tick();
    setInterval(tick, 1000);
  });

  // Onay isteyen formlar: <form data-confirm="Emin misiniz?">
  document.querySelectorAll("form[data-confirm]").forEach((form) => {
    form.addEventListener("submit", (e) => {
      if (!window.confirm(form.dataset.confirm)) e.preventDefault();
    });
  });

  // Galeri büyütme (Bootstrap modal)
  const modalEl = document.getElementById("lightbox");
  if (modalEl && window.bootstrap) {
    const modal = new bootstrap.Modal(modalEl);
    document.querySelectorAll("[data-lightbox]").forEach((a) => {
      a.addEventListener("click", (e) => {
        e.preventDefault();
        document.getElementById("lightboxImg").src = a.getAttribute("href");
        document.getElementById("lightboxImg").alt = a.dataset.title || "";
        document.getElementById("lightboxTitle").textContent = a.dataset.title || "";
        modal.show();
      });
    });
  }
})();
