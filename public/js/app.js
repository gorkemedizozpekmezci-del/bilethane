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

  // Bağlantı kopyalama: <button data-copy="https://...">
  document.querySelectorAll("[data-copy]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const label = btn.querySelector("span");
      try {
        await navigator.clipboard.writeText(btn.dataset.copy);
        if (label) { const old = label.textContent; label.textContent = "Kopyalandı!"; setTimeout(() => { label.textContent = old; }, 1800); }
      } catch {
        window.prompt("Bağlantıyı kopyalayın:", btn.dataset.copy);
      }
    });
  });

  // Koyu / açık tema düğmesi (tercih tarayıcıda saklanır)
  const root = document.documentElement;
  const syncIcon = () => {
    document.querySelectorAll("[data-theme-toggle] i").forEach((i) => {
      i.className = root.dataset.theme === "dark" ? "bi bi-sun" : "bi bi-moon-stars";
    });
  };
  syncIcon();
  document.querySelectorAll("[data-theme-toggle]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const dark = root.dataset.theme !== "dark";
      if (dark) { root.dataset.theme = "dark"; root.dataset.bsTheme = "dark"; } else { delete root.dataset.theme; delete root.dataset.bsTheme; }
      try { localStorage.setItem("bh-theme", dark ? "dark" : "light"); } catch (e) { /* yok say */ }
      syncIcon();
    });
  });

  // Koltuk seçimi: seçilen koltuk sayısını ve tutarı göster, limiti aşmayı engelle
  const seatForm = document.querySelector("[data-seat-form]");
  if (seatForm) {
    const max = Number(seatForm.dataset.max);
    const price = Number(seatForm.dataset.price);
    const out = seatForm.querySelector("[data-seat-summary]");
    const submit = seatForm.querySelector("button[type=submit]");
    const fmt = new Intl.NumberFormat("tr-TR");
    const update = () => {
      const picked = [...seatForm.querySelectorAll("input[name^=seats]:checked")];
      out.textContent = picked.length
        ? `${picked.length} koltuk: ${picked.map((i) => i.value).join(", ")} · ${fmt.format(picked.length * price)} ₺`
        : "Henüz koltuk seçmediniz.";
      submit.disabled = picked.length === 0;
      seatForm.querySelectorAll("input[name^=seats]:not(:checked)").forEach((i) => {
        if (!i.dataset.taken) i.disabled = picked.length >= max;
      });
    };
    seatForm.addEventListener("change", update);
    update();
  }
})();
