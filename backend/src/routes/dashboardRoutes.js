const express = require("express");
const router = express.Router();

const {
    getDashboardStats,
    getDashboardRecent
} = require("../controllers/dashboardController");
const { requireAuth } = require("../middleware/authMiddleware");

router.use(requireAuth);

router.get("/stats", getDashboardStats);
router.get("/recent", getDashboardRecent);

module.exports = router;
