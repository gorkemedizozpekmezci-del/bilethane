// Slugify: başlıklardan okunabilir URL parçası üretir.
// "Harbiye Açık Hava Konseri" -> "harbiye-acik-hava-konseri"
const slugify = require("slugify");
const { Op } = require("sequelize");

function makeSlug(text) {
  return slugify(String(text || ""), { lower: true, strict: true, locale: "tr", trim: true });
}

// Aynı slug başka bir kayıtta varsa sonuna -2, -3 ... ekler.
async function uniqueSlug(Model, text, excludeId) {
  const base = makeSlug(text) || "icerik";
  let slug = base;
  let i = 2;
  for (;;) {
    const where = { slug };
    if (excludeId) where.id = { [Op.ne]: excludeId };
    const exists = await Model.findOne({ where, attributes: ["id"] });
    if (!exists) return slug;
    slug = `${base}-${i++}`;
  }
}

// Model hook'u: kayıt oluşturulurken veya başlık değişince slug'ı yeniden üretir.
function slugHook(Model, field) {
  Model.beforeValidate(async (instance) => {
    if (instance.slug && !instance.changed(field)) return;
    instance.slug = await uniqueSlug(Model, instance[field], instance.id);
  });
}

module.exports = { makeSlug, uniqueSlug, slugHook };
