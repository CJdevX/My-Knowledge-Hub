const express = require("express");
const router = express.Router();
const {
    previewPostUrl,
    createPost,
    getAllPosts,
    searchPostsByTags,
    getSinglePost,
    updatePost,
    deletePost,
    archiveLibraryPost,
    restoreLibraryPost,
    getPostImage
} = require("../controllers/postControllers");
const {
    archivePost,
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
router.get("/:id/images/:imageId", getPostImage);
router.put("/:id", updatePost);
router.patch("/:id/archive", archiveLibraryPost);
router.patch("/:id/restore", restoreLibraryPost);
router.delete("/:id", deletePost);
router.post("/:id/archive", archivePost);

module.exports = router;
