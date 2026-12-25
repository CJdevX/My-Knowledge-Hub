const express = require("express");

const router = express.Router();

const {
    connectGoogle,
    googleCallback,
    getConnectedAccounts,
    disconnectGoogleAccount,
    setPrimaryGoogleAccount
} = require("../controllers/googleController");
const { requireAuth } = require("../middleware/authMiddleware");

router.use(requireAuth);

router.get("/connect", connectGoogle);
router.get("/callback", googleCallback);
router.get("/accounts", getConnectedAccounts);
router.patch("/accounts/:id/primary", setPrimaryGoogleAccount);
router.delete("/accounts/:id", disconnectGoogleAccount);

module.exports = router;