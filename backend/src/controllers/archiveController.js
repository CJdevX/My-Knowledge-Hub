const { formatGoogleAuthError } = require("../services/googleAuthService");
const {
    getGoogleDocumentContent,
    getGoogleDocInlineImageBuffer
} = require("../services/googleDocsService");
const { findPostById } = require("../services/indexService");
const { getOwnedFile } = require("../services/fileService");
const { isSafeId } = require("../utils/validators");

const getArchivedPostContent = async (req, res) => {
    try {
        const { id } = req.params;
        if (!isSafeId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid post ID"
            });
        }

        const post = await findPostById({
            userId: req.user._id,
            postId: id
        });

        if (!post) {
            return res.status(404).json({
                success: false,
                message: "Post not found"
            });
        }

        if (!post.googleDocId) {
            return res.status(400).json({
                success: false,
                message: "This post does not have a Google Docs document"
            });
        }

        const doc = await getGoogleDocumentContent({
            documentId: post.googleDocId,
            userId: req.user._id
        });

        return res.status(200).json({
            success: true,
            data: {
                postId: post.id,
                title: post.title,
                documentId: doc.documentId,
                documentTitle: doc.title,
                text: doc.text,
                paragraphs: doc.paragraphs
            }
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: formatGoogleAuthError(error) || "Failed to retrieve document content"
        });
    }
};

const getArchivedDocInlineImage = async (req, res) => {
    try {
        const { id, objectId } = req.params;
        const fallbackIndex = Math.max(0, parseInt(req.query.index, 10) || 0);

        if (!isSafeId(id) || !objectId) {
            return res.status(400).json({
                success: false,
                message: "Invalid post ID or image object ID"
            });
        }

        const post = await findPostById({
            userId: req.user._id,
            postId: id
        });

        if (!post) {
            return res.status(404).json({
                success: false,
                message: "Post not found"
            });
        }

        if (post.googleDocId) {
            try {
                const { buffer, mimeType } = await getGoogleDocInlineImageBuffer({
                    documentId: post.googleDocId,
                    objectId,
                    userId: req.user._id
                });
                res.set("Content-Type", mimeType || "image/jpeg");
                res.set("Cache-Control", "private, max-age=3600");
                return res.send(buffer);
            } catch (docErr) {
                console.warn("Google Doc inline image fetch failed, trying Drive image:", docErr.message);
            }
        }

        const fallbackFileId = (post.imageFileIds || [])[fallbackIndex] || (post.imageFileIds || [])[0];
        if (fallbackFileId) {
            const file = await getOwnedFile({
                fileId: fallbackFileId,
                userId: req.user._id
            });
            res.set("Content-Type", file.mimeType || "image/jpeg");
            res.set("Cache-Control", "private, max-age=3600");
            return res.send(file.buffer);
        }

        return res.status(404).json({
            success: false,
            message: "Embedded image could not be loaded"
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: formatGoogleAuthError(error) || "Failed to load embedded image"
        });
    }
};

module.exports = {
    getArchivedPostContent,
    getArchivedDocInlineImage
};
