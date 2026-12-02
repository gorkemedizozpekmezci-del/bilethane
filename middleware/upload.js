// Resim yükleme (multer). Dosyalar public/uploads klasörüne rastgele isimle kaydedilir.
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");

const UPLOAD_DIR = path.join(__dirname, "..", "public", "uploads");
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const ALLOWED = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif" };

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (req, file, cb) => cb(null, crypto.randomBytes(12).toString("hex") + ALLOWED[file.mimetype]),
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (ALLOWED[file.mimetype]) return cb(null, true);
    const err = new Error("Yalnızca JPG, PNG, WEBP veya GIF resim yükleyebilirsiniz.");
    err.userMessage = err.message;
    cb(err);
  },
});

// Yüklenen dosyanın sitedeki adresi
const publicUrl = (file) => (file ? `/static/uploads/${file.filename}` : null);

// /static/uploads/... altındaki eski bir dosyayı siler (başka bir yeri silmez).
function removeUpload(url) {
  if (!url || !url.startsWith("/static/uploads/")) return;
  const file = path.join(UPLOAD_DIR, url.replace("/static/uploads/", ""));
  if (!file.startsWith(UPLOAD_DIR)) return;
  fs.unlink(file, () => {});
}

module.exports = { upload, publicUrl, removeUpload };
