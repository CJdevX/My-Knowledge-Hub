const express = require("express");
const router = express.Router();
const {
    previewPostUrl,
    createPost,
    getAllPosts,
    searchPostsByTags,
    getSinglePost,
    updatePost,
    deletePost
} = require("../controllers/postControllers");
const {
    getArchivedPostContent,
    getArchivedDocInlineImage
} = require("../controllers/archiveController");
const { requireAuth } = require("../middleware/authMiddleware");

router.use(requireAuth);

router.post("/preview", previewPostUrl);
router.post("/", createPost);
router.get("/", getAllPosts);
router.get("/search", searchPostsByTags);
router.get("/:id", getSinglePost);
router.get("/:id/content", getArchivedPostContent);
router.get("/:id/doc-images/:objectId", getArchivedDocInlineImage);
router.put("/:id", updatePost);
router.delete("/:id", deletePost);

module.exports = router;
