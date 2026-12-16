// Kapıda bilet kontrolü: telefonun (veya bilgisayarın) kamerasıyla QR kod okuma.
// Kamera görüntüsü <video> ile alınır, her karede <canvas>'a çizilir ve jsQR kütüphanesiyle QR aranır.
// QR bulununca içeriği ("BILETHANE:sipariş:bilet") kod kutusuna yazılır ve form gönderilir.
// Not: Tarayıcılar kamerayı yalnızca güvenli bağlantıda (HTTPS veya localhost) açar.
(() => {
  const button = document.querySelector("[data-qr-start]");
  if (!button) return;
  const box = document.querySelector("[data-qr-box]");
  const video = box.querySelector("video");
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const status = document.querySelector("[data-qr-status]");
  const input = document.getElementById("kod");
  const form = input.form;
  let stream = null;
  let frame = null;

  const say = (text) => { status.textContent = text; };

  async function start() {
    if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      say("Kamera bu bağlantıda açılamıyor. Tarayıcılar kamerayı yalnızca HTTPS veya localhost adresinde açar.");
      return;
    }
    try {
      // facingMode "environment": telefonda arka kamera
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
    } catch (err) {
      say(err.name === "NotAllowedError" ? "Kamera izni verilmedi. Adres çubuğundaki kamera simgesinden izin verebilirsiniz." : `Kamera açılamadı (${err.name}).`);
      return;
    }
    video.srcObject = stream;
    await video.play();
    box.hidden = false;
    button.innerHTML = '<i class="bi bi-camera-video-off"></i> Kamerayı kapat';
    say("QR kodu kameraya gösterin…");
    scan();
  }

  function stop() {
    if (frame) cancelAnimationFrame(frame);
    if (stream) stream.getTracks().forEach((t) => t.stop());
    stream = null;
    box.hidden = true;
    button.innerHTML = '<i class="bi bi-camera"></i> Kamerayla okut';
  }

  function scan() {
    if (!stream) return;
    if (video.readyState === video.HAVE_ENOUGH_DATA) {
      // Hız için görüntü en fazla 640 piksel genişliğe küçültülür
      const scale = Math.min(1, 640 / video.videoWidth);
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const qr = window.jsQR(image.data, image.width, image.height, { inversionAttempts: "dontInvert" });
      if (qr && qr.data) {
        stop();
        if (navigator.vibrate) navigator.vibrate(120);
        input.value = qr.data.slice(0, 100);
        say("QR okundu, bilet kontrol ediliyor…");
        // Sonuç sayfasında kamera kendiliğinden yeniden açılsın (sıradaki kişi için)
        const again = document.createElement("input");
        again.type = "hidden";
        again.name = "kamera";
        again.value = "1";
        form.append(again);
        form.submit();
        return;
      }
    }
    frame = requestAnimationFrame(scan);
  }

  button.addEventListener("click", () => (stream ? stop() : start()));
  window.addEventListener("pagehide", stop);
  // Önceki okumadan gelindiyse kamerayı yeniden aç (izin daha önce verildiği için sormaz)
  if (new URLSearchParams(location.search).get("kamera") === "1") start();
})();
