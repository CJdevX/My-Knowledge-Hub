const mongoose = require("mongoose");

const Post = require("../models/Post");

const { formatGoogleAuthError } = require("../services/googleAuthService");
const {
    createGoogleDocument,
    deleteGoogleDocument,
    getGoogleDocumentContent,
    getGoogleDocInlineImageBuffer
} = require("../services/googleDocsService");
const { fetchImageAsset } = require("../services/urlPreviewService");
const { normalizeImagesInput, parseDataUrlImage } = require("./postControllers");

const archivePost = async (req, res) => {
    let post;
    let createdDocument = null;

    try {
        const { id } = req.params;
        const { content, accountId = null, images } = req.body;

        // Validate Post ID
        if (!mongoose.isValidObjectId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid post ID"
            });
        }

        if (accountId !== null && accountId !== undefined && !mongoose.isValidObjectId(accountId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid Google storage account ID"
            });
        }

        // Validate content
        if (typeof content !== "string" || !content.trim()) {
            return res.status(400).json({
                success: false,
                message: "Post content is required"
            });
        }

        const normalizedImages = normalizeImagesInput(images);
        if (!normalizedImages.valid) {
            return res.status(400).json({
                success: false,
                message: normalizedImages.message
            });
        }

        // Atomically claim the post so concurrent archive calls cannot race
        post = await Post.findOneAndUpdate(
            {
                _id: id,
                userId: req.user._id,
                status: { $in: ["pending", "failed"] },
                "storage.documentId": null
            },
            {
                $set: { status: "processing" }
            },
            {
                returnDocument: "after"
            }
        );

        if (!post) {
            const existingPost = await Post.findOne({
                _id: id,
                userId: req.user._id
            });

            if (!existingPost) {
                return res.status(404).json({
                    success: false,
                    message: "Post not found"
                });
            }

            if (
                existingPost.status === "archived" ||
                existingPost.storage?.documentId
            ) {
                return res.status(409).json({
                    success: false,
                    message: "This post is already archived"
                });
            }

            return res.status(409).json({
                success: false,
                message: "This post is currently being archived"
            });
        }

        // Resolve image buffers so they can be embedded directly into Google Docs
        const sourceImages = normalizedImages.provided
            ? normalizedImages.value
            : Array.isArray(post.images)
                ? post.images
                : [];

        const docImages = [];
        const finalImages = [];

        for (let idx = 0; idx < sourceImages.length; idx += 1) {
            const img = sourceImages[idx];
            const markerId = img.markerId || String(idx + 1);
            let buffer = null;
            let mimeType = img.mimeType || "";
            let fileName = img.fileName || "";
            let dataUrl = img.dataUrl || "";

            try {
                if (dataUrl) {
                    const parsed = parseDataUrlImage(dataUrl);
                    if (parsed) {
                        buffer = parsed.buffer;
                        mimeType = parsed.mimeType;
                    }
                } else if (img.url) {
                    const asset = await fetchImageAsset(img.url);
                    buffer = asset.buffer;
                    mimeType = asset.mimeType;
                    fileName = fileName || asset.fileName;
                    if (buffer.length <= 2 * 1024 * 1024) {
                        dataUrl = `data:${mimeType};base64,${buffer.toString("base64")}`;
                    }
                }
            } catch (imageError) {
                console.warn("Image fetch for Google Docs embed skipped:", imageError.message);
            }

            docImages.push({
                markerId,
                url: img.url || "",
                buffer,
                mimeType,
                fileName: fileName || `post-image-${idx + 1}.jpg`
            });

            finalImages.push({
                markerId,
                url: img.url || "",
                dataUrl,
                driveFileId: null,
                mimeType,
                fileName
            });
        }

        // Create Google Docs document with inline embedded images at marker positions
        createdDocument = await createGoogleDocument({
            title: post.title,
            content: content.trim(),
            sourceUrl: post.source?.url || "",
            images: docImages,
            userId: req.user._id,
            accountId: accountId || null
        });

        // Save content, images, and Google Docs reference in MongoDB
        post.content = content.trim();
        post.images = finalImages;
        post.attachments = [];
        post.storage.provider = "google_drive";
        post.storage.accountId = createdDocument.accountId;
        post.storage.documentId = createdDocument.documentId;
        post.storage.documentUrl = createdDocument.documentUrl;

        post.status = "archived";

        await post.save();

        return res.status(200).json({
            success: true,
            message: "Post archived successfully",
            data: {
                postId: post._id,
                title: post.title,
                status: post.status,
                documentId: createdDocument.documentId,
                documentUrl: createdDocument.documentUrl,
                accountEmail: createdDocument.accountEmail,
                embeddedImagesCount: createdDocument.embeddedImagesCount || 0
            }
        });

    } catch (error) {
        console.error("Archive Error:", error.message);

        // Roll back the created Google Doc if MongoDB persistence failed
        if (createdDocument?.documentId) {
            try {
                await deleteGoogleDocument({
                    documentId: createdDocument.documentId,
                    userId: req.user._id,
                    accountId: createdDocument.accountId
                });
            } catch (cleanupError) {
                console.error(
                    `Failed to roll back Google Doc ${createdDocument.documentId}:`,
                    cleanupError.message
                );
            }
        }

        // Mark failed if the post was claimed
        if (post) {
            try {
                post.storage.accountId = null;
                post.storage.documentId = null;
                post.status = "failed";
                await post.save();
            } catch (saveError) {
                console.error(
                    "Failed to update post status:",
                    saveError.message
                );
            }
        }

        const friendlyMessage = formatGoogleAuthError(error);
        return res.status(500).json({
            success: false,
            message: friendlyMessage || "Failed to archive post",
            error: error.message
        });
    }
};

const getArchivedPostContent = async (req, res) => {
    try {
        const { id } = req.params;

        if (!mongoose.isValidObjectId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid post ID"
            });
        }

        const post = await Post.findOne({
            _id: id,
            userId: req.user._id
        });

        if (!post) {
            return res.status(404).json({
                success: false,
                message: "Post not found"
            });
        }

        if (!post.storage?.documentId) {
            return res.status(400).json({
                success: false,
                message: "This post has not been archived to Google Docs yet"
            });
        }

        const doc = await getGoogleDocumentContent({
            documentId: post.storage.documentId,
            userId: req.user._id,
            accountId: post.storage.accountId
        });

        // Backfill MongoDB content for posts archived before content was persisted locally
        if (!post.content && doc.text) {
            let extractedContent = doc.text;
            if (post.source?.url) {
                const sourceSuffix = `\n\nSource: ${post.source.url}`;
                if (extractedContent.endsWith(sourceSuffix)) {
                    extractedContent = extractedContent.slice(0, -sourceSuffix.length).trim();
                }
            }

            if (extractedContent) {
                post.content = extractedContent;
                await post.save().catch((saveErr) => {
                    console.error("Failed to backfill post content:", saveErr.message);
                });
            }
        }

        return res.status(200).json({
            success: true,
            data: {
                postId: post._id,
                title: post.title,
                documentId: doc.documentId,
                documentTitle: doc.title,
                text: doc.text,
                paragraphs: doc.paragraphs
            }
        });
    } catch (error) {
        console.error("Get Archived Content Error:", error.message);

        const friendlyMessage = formatGoogleAuthError(error);
        return res.status(500).json({
            success: false,
            message: friendlyMessage || "Failed to retrieve archived document content",
            error: error.message
        });
    }
};

const getArchivedDocInlineImage = async (req, res) => {
    try {
        const { id, objectId } = req.params;
        const fallbackIndex = Math.max(0, parseInt(req.query.index, 10) || 0);

        if (!mongoose.isValidObjectId(id) || !objectId) {
            return res.status(400).json({
                success: false,
                message: "Invalid post ID or image object ID"
            });
        }

        const post = await Post.findOne({
            _id: id,
            userId: req.user._id
        });

        if (!post) {
            return res.status(404).json({
                success: false,
                message: "Post not found"
            });
        }

        if (post.storage?.documentId) {
            try {
                const { buffer, mimeType } = await getGoogleDocInlineImageBuffer({
                    documentId: post.storage.documentId,
                    objectId,
                    userId: req.user._id,
                    accountId: post.storage.accountId
                });
                res.set("Content-Type", mimeType || "image/jpeg");
                res.set("Cache-Control", "private, max-age=3600");
                return res.send(buffer);
            } catch (docImgErr) {
                console.warn("Google Doc inline image fetch failed, falling back to post.images:", docImgErr.message);
            }
        }

        const fallbackImage = (post.images || [])[fallbackIndex] || (post.images || [])[0];
        if (fallbackImage?.dataUrl) {
            const parsed = parseDataUrlImage(fallbackImage.dataUrl);
            if (parsed) {
                res.set("Content-Type", parsed.mimeType);
                res.set("Cache-Control", "private, max-age=3600");
                return res.send(parsed.buffer);
            }
        }

        if (fallbackImage?.url) {
            const asset = await fetchImageAsset(fallbackImage.url);
            res.set("Content-Type", asset.mimeType || fallbackImage.mimeType || "image/jpeg");
            res.set("Cache-Control", "private, max-age=3600");
            return res.send(asset.buffer);
        }

        return res.status(404).json({
            success: false,
            message: "Embedded image could not be loaded"
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message || "Failed to load embedded document image"
        });
    }
};

module.exports = {
    archivePost,
    getArchivedPostContent,
    getArchivedDocInlineImage
};