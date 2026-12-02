const router = require("express").Router();
const auth = require("../controller/auth");
const { guestOnly } = require("../middleware/auth");

router.get("/giris", guestOnly, auth.loginForm);
router.post("/giris", guestOnly, auth.login);
router.get("/kayit", guestOnly, auth.registerForm);
router.post("/kayit", guestOnly, auth.register);
router.post("/cikis", auth.logout);

module.exports = router;
