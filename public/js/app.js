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
    const earlyPrice = Number(seatForm.dataset.earlyPrice);
    const earlyLeft = Number(seatForm.dataset.earlyLeft) || 0;
    // Erken kuşak: ilk koltuklar erken kuşak fiyatından, kalanlar normal fiyattan
    const totalFor = (n) => Math.min(n, earlyLeft) * earlyPrice + Math.max(0, n - earlyLeft) * price;
    const out = seatForm.querySelector("[data-seat-summary]");
    const submit = seatForm.querySelector("button[type=submit]");
    const fmt = new Intl.NumberFormat("tr-TR");
    const update = () => {
      const picked = [...seatForm.querySelectorAll("input[name^=seats]:checked")];
      out.textContent = picked.length
        ? `${picked.length} koltuk: ${picked.map((i) => i.value).join(", ")} · ${fmt.format(totalFor(picked.length))} ₺`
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

// İnternetten (link ile) çekilen bir görsel açılamazsa (bağlantı yok, adres bozuk) yer tutucu gösterilir
(() => {
  const fallback = (img) => {
    if (img.dataset.fallback || !/^https?:/i.test(img.getAttribute("src") || "")) return;
    img.dataset.fallback = "1";
    img.src = "/static/img/placeholder.svg";
  };
  document.addEventListener("error", (e) => { if (e.target.tagName === "IMG") fallback(e.target); }, true);
  // Bu dosya yüklenmeden önce hata vermiş görseller
  document.querySelectorAll("img").forEach((img) => { if (img.complete && img.naturalWidth === 0) fallback(img); });
})();

// =====================================================================
// JSON API kullanan özellikler (fetch + async/await)
// =====================================================================
(function () {
  const csrfToken = () => {
    const el = document.querySelector('input[name="_csrf"]');
    return el ? el.value : "";
  };

  // JSON isteği yardımcı fonksiyonu
  async function getJson(url) {
    const res = await fetch(url, { headers: { Accept: "application/json" }, credentials: "same-origin" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  // ---- 1) Yazarken anlık etkinlik araması: GET /api/etkinlikler?q= ----
  const input = document.querySelector("[data-live-search]");
  const box = document.getElementById("liveSearchResults");
  if (input && box) {
    let timer = null;
    let lastQuery = "";
    const close = () => { box.hidden = true; input.setAttribute("aria-expanded", "false"); };
    const fmtDate = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short" });
    const render = (data, q) => {
      box.replaceChildren(); // güvenli: innerHTML kullanılmıyor (XSS'e karşı textContent)
      if (!data.events.length) {
        const empty = document.createElement("div");
        empty.className = "bh-live-empty";
        empty.textContent = `"${q}" için sonuç bulunamadı`;
        box.append(empty);
      }
      for (const e of data.events) {
        const a = document.createElement("a");
        a.href = e.url;
        a.className = "bh-live-item";
        a.setAttribute("role", "option");
        const title = document.createElement("strong");
        title.textContent = e.title;
        const meta = document.createElement("small");
        meta.textContent = `${e.category ? e.category.name + " · " : ""}${e.city} · ${fmtDate.format(new Date(e.startsAt))}${e.minPrice !== null ? " · " + e.minPrice.toLocaleString("tr-TR") + " ₺'den" : ""}`;
        a.append(title, meta);
        box.append(a);
      }
      const all = document.createElement("a");
      all.href = `/etkinlikler?q=${encodeURIComponent(q)}`;
      all.className = "bh-live-all";
      all.textContent = "Tüm sonuçları göster →";
      box.append(all);
      box.hidden = false;
      input.setAttribute("aria-expanded", "true");
    };
    input.addEventListener("input", () => {
      clearTimeout(timer);
      const q = input.value.trim();
      if (q.length < 2) return close();
      timer = setTimeout(async () => {
        lastQuery = q;
        try {
          const data = await getJson(`/api/etkinlikler?q=${encodeURIComponent(q)}&limit=6`);
          if (q === lastQuery) render(data, q); // eski yanıtlar yenisinin üstüne yazmasın
        } catch {
          close();
        }
      }, 250);
    });
    input.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
    document.addEventListener("click", (e) => { if (!box.contains(e.target) && e.target !== input) close(); });
  }

  // ---- 2) Sayfa yenilenmeden favori: POST /api/favoriler/:id (X-CSRF-Token başlığıyla) ----
  document.querySelectorAll('form[action^="/favori/"]').forEach((form) => {
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const id = form.getAttribute("action").split("/").pop();
      const btn = form.querySelector("button");
      try {
        const res = await fetch(`/api/favoriler/${id}`, {
          method: "POST",
          headers: { "X-CSRF-Token": csrfToken(), Accept: "application/json" },
          credentials: "same-origin",
        });
        if (!res.ok) throw new Error();
        const data = await res.json();
        // Aynı etkinliğe ait tüm kalp butonlarını güncelle
        document.querySelectorAll(`form[action="/favori/${id}"] button`).forEach((b) => {
          b.classList.toggle("is-fav", data.favorite);
          b.classList.toggle("is-on", data.favorite);
          b.setAttribute("aria-pressed", String(data.favorite));
          const icon = b.querySelector("i");
          if (icon) icon.className = data.favorite ? "bi bi-heart-fill" : "bi bi-heart";
          const label = [...b.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
          if (label) label.textContent = data.favorite ? " Favorilerde" : " Favorilere ekle";
          b.title = data.favorite ? "Favorilerden çıkar" : "Favorilere ekle";
        });
        btn.blur();
      } catch {
        form.submit(); // API çalışmazsa normal form gönderimi
      }
    });
  });

  // ---- 3) Koltuk planının canlı güncellenmesi: GET /api/etkinlikler/:slug/koltuklar/:id ----
  const seatForm = document.querySelector("[data-seat-form][data-api]");
  if (seatForm) {
    const alertBox = seatForm.querySelector("[data-seat-alert]");
    const refresh = async () => {
      try {
        const data = await getJson(seatForm.dataset.api);
        const lost = [];
        for (const label of data.taken) {
          const inp = document.getElementById(`s-${label}`);
          if (!inp || inp.dataset.taken) continue;
          if (inp.checked) lost.push(label);
          inp.checked = false;
          inp.disabled = true;
          inp.dataset.taken = "1";
          const lab = seatForm.querySelector(`label[for="s-${label}"]`);
          if (lab) lab.classList.add("is-taken");
        }
        if (lost.length && alertBox) {
          alertBox.textContent = `${lost.join(", ")} numaralı koltuk az önce başka biri tarafından alındı, seçiminizden çıkarıldı.`;
          alertBox.hidden = false;
        }
        seatForm.dispatchEvent(new Event("change"));
      } catch { /* bağlantı sorunu: bir sonraki denemede tekrar */ }
    };
    setInterval(refresh, 15000);
  }

  // ---- 5) Etkinlik günü hava durumu: GET /api/etkinlikler/:slug/hava (sunucu Open-Meteo'dan çeker) ----
  const weatherBox = document.querySelector("[data-weather]");
  if (weatherBox) {
    (async () => {
      try {
        const w = await getJson(weatherBox.dataset.weather);
        weatherBox.replaceChildren();
        if (!w.available) {
          const p = document.createElement("span");
          p.className = "text-secondary small";
          p.textContent = w.reason;
          weatherBox.append(p);
          return;
        }
        const icon = document.createElement("i");
        icon.className = `bi bi-${w.icon} bh-weather-icon`;
        icon.setAttribute("aria-hidden", "true");
        const temp = document.createElement("div");
        temp.className = "bh-weather-temp";
        temp.textContent = `${w.temperature}°C`;
        const info = document.createElement("div");
        const title = document.createElement("div");
        title.className = "fw-semibold";
        title.textContent = `${w.text} · saat ${w.time.slice(11, 16)}`;
        const meta = document.createElement("div");
        meta.className = "bh-weather-meta";
        meta.textContent = [
          w.precipitationProbability !== null ? `Yağış ihtimali %${w.precipitationProbability}` : null,
          w.windSpeed !== null ? `Rüzgâr ${w.windSpeed} km/s` : null,
          `Kaynak: ${w.source}`,
        ].filter(Boolean).join(" · ");
        info.append(title, meta);
        weatherBox.append(icon, temp, info);
      } catch {
        weatherBox.textContent = "Hava durumu şu an alınamadı.";
      }
    })();
  }

  // ---- 6) "Şu an X kişi bu etkinliğe bakıyor": GET /api/etkinlikler/:slug/izleyenler ----
  // Sayfa açıkken 15 saniyede bir sunucuya "hâlâ buradayım" denir; sekme arka plandayken istek atılmaz.
  const viewersBox = document.querySelector("[data-viewers]");
  if (viewersBox) {
    const label = viewersBox.querySelector("[data-viewers-text]");
    const refreshViewers = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const { viewers } = await getJson(viewersBox.dataset.viewers);
        label.textContent = viewers > 1 ? `Şu an ${viewers} kişi bu etkinliğe bakıyor` : "Şu an bu etkinliğe bakan tek kişi sizsiniz";
      } catch { /* bağlantı sorunu: bir sonraki denemede tekrar */ }
    };
    setInterval(refreshViewers, 15000);
    document.addEventListener("visibilitychange", refreshViewers);
  }

  // ---- 4) Bildirim sayısını kendiliğinden yenile: GET /api/bildirimler ----
  const bell = document.querySelector("[data-bell]");
  if (bell) {
    setInterval(async () => {
      try {
        const data = await getJson("/api/bildirimler");
        let badge = bell.querySelector(".bh-bell-count");
        if (data.unread && !badge) {
          badge = document.createElement("span");
          badge.className = "bh-bell-count";
          bell.append(badge);
        }
        if (badge) {
          if (data.unread) badge.textContent = data.unread > 9 ? "9+" : String(data.unread);
          else badge.remove();
        }
      } catch { /* yok say */ }
    }, 60000);
  }
})();
