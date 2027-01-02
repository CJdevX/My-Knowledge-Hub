const express = require("express");
const router = express.Router();

const {
    uploadFile,
    getFile,
    removeFile
} = require("../controllers/fileController");
const { requireAuth } = require("../middleware/authMiddleware");

router.use(requireAuth);

router.post("/upload", uploadFile);
router.get("/:fileId", getFile);
router.delete("/:fileId", removeFile);

module.exports = router;
