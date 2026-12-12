const router = require("express").Router();
const auth = require("../controller/auth");
const { guestOnly } = require("../middleware/auth");

router.get("/giris", guestOnly, auth.loginForm);
router.post("/giris", guestOnly, auth.login);
router.get("/kayit", guestOnly, auth.registerForm);
router.post("/kayit", guestOnly, auth.register);
router.post("/cikis", auth.logout);
router.get("/sifremi-unuttum", guestOnly, auth.forgotForm);
router.post("/sifremi-unuttum", guestOnly, auth.forgot);
router.get("/sifre-sifirla/:token", auth.resetForm);
router.post("/sifre-sifirla/:token", auth.reset);

module.exports = router;
