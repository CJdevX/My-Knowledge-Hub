const express = require("express");

const router = express.Router();

const {
    connectGoogle,
    googleCallback,
    getConnectedAccounts,
    getGoogleStatus,
    disconnectGoogle,
    disconnectGoogleAccount,
    setPrimaryGoogleAccount
} = require("../controllers/googleController");
const { requireAuth } = require("../middleware/authMiddleware");

router.use(requireAuth);

// Spec-aligned OAuth endpoints
router.get("/auth", connectGoogle);
router.get("/callback", googleCallback);
router.get("/status", getGoogleStatus);
router.post("/disconnect", disconnectGoogle);

// Existing multi-account endpoints kept for frontend compatibility
router.get("/connect", connectGoogle);
router.get("/accounts", getConnectedAccounts);
router.patch("/accounts/:id/primary", setPrimaryGoogleAccount);
router.delete("/accounts/:id", disconnectGoogleAccount);

module.exports = router;
