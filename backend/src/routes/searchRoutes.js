const express = require("express");
const router = express.Router();

const { handleSearch } = require("../controllers/searchController");
const { requireAuth } = require("../middleware/authMiddleware");

router.use(requireAuth);

router.get("/", handleSearch);
router.post("/", handleSearch);

module.exports = router;
