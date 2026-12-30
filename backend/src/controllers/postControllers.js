const mongoose = require('mongoose');
const Post = require('../models/Post');
const { extractUrlPreview, fetchImageAsset } = require('../services/urlPreviewService');
const { deleteGoogleDocument, getGoogleDriveFileBuffer } = require('../services/googleDocsService');

const MAX_POST_IMAGES = 10;
const DATA_URL_IMAGE_REGEX = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/;

const parseDataUrlImage = (dataUrl) => {
    if (typeof dataUrl !== "string") return null;
    const match = dataUrl.trim().match(DATA_URL_IMAGE_REGEX);
    if (!match) return null;

    const mimeType = match[1].toLowerCase();
    const buffer = Buffer.from(match[2], "base64");
    if (!buffer.length) return null;

    return { mimeType, buffer };
};

const normalizeImagesInput = (images) => {
    if (images === undefined) {
        return { valid: true, provided: false, value: [] };
    }

    if (!Array.isArray(images)) {
        return { valid: false, message: "Images must be an array" };
    }

    const normalized = [];
    for (const item of images.slice(0, MAX_POST_IMAGES)) {
        if (!item || typeof item !== "object" || Array.isArray(item)) {
            return { valid: false, message: "Each image entry must be an object" };
        }

        const rawUrl = typeof item.url === "string" ? item.url.trim() : "";
        const rawDataUrl = typeof item.dataUrl === "string" ? item.dataUrl.trim() : "";
        const driveFileId = typeof item.driveFileId === "string" && item.driveFileId.trim()
            ? item.driveFileId.trim()
            : null;

        let validUrl = "";
        if (rawUrl) {
            try {
                const parsed = new URL(rawUrl);
                if (parsed.protocol === "http:" || parsed.protocol === "https:") {
                    validUrl = parsed.toString();
                } else {
                    return { valid: false, message: "Image URL must use HTTP or HTTPS" };
                }
            } catch {
                return { valid: false, message: "Invalid image URL" };
            }
        }

        let validDataUrl = "";
        let parsedDataMime = "";
        if (rawDataUrl) {
            const parsed = parseDataUrlImage(rawDataUrl);
            if (!parsed) {
                return { valid: false, message: "Invalid uploaded image data" };
            }
            if (parsed.buffer.length > 10 * 1024 * 1024) {
                return { valid: false, message: "Uploaded image exceeds 10 MB limit" };
            }
            validDataUrl = rawDataUrl;
            parsedDataMime = parsed.mimeType;
        }

        if (!validUrl && !validDataUrl && !driveFileId) {
            continue;
        }

        normalized.push({
            markerId: typeof item.markerId === "string" && item.markerId.trim()
                ? item.markerId.trim().slice(0, 32)
                : "",
            url: validUrl,
            dataUrl: validDataUrl,
            driveFileId,
            mimeType: typeof item.mimeType === "string" && item.mimeType.trim()
                ? item.mimeType.trim()
                : parsedDataMime,
            fileName: typeof item.fileName === "string" && item.fileName.trim()
                ? item.fileName.trim().slice(0, 120)
                : ""
        });
    }

    return { valid: true, provided: true, value: normalized };
};

// Helper: Normalize tags
const normalizeTags = (tags) => {
    if (!Array.isArray(tags)) {
        return [];
    }

    return [...new Set(
        tags
            .filter(tag => typeof tag === "string")
            .map(tag => tag.trim().toLowerCase().replace(/^#+/, ""))
            .filter(tag => tag.length > 0)
    )];
};

// Helper: Normalize and validate source URL
const normalizeSourceUrl = (url) => {
    if (url === undefined || url === null) {
        return { valid: true, value: null };
    }

    if (typeof url !== "string") {
        return { valid: false, value: null };
    }

    const trimmed = url.trim();
    return { valid: true, value: trimmed.length > 0 ? trimmed : null };
};

// Helper: Map Mongoose/DB errors to appropriate HTTP status codes
const handleControllerError = (res, error, fallbackMessage) => {
    if (error?.code === 11000) {
        return res.status(409).json({
            success: false,
            message: "A post with this source URL already exists"
        });
    }

    if (error?.name === "ValidationError" || error?.name === "CastError") {
        return res.status(400).json({
            success: false,
            message: error.message
        });
    }

    return res.status(500).json({
        success: false,
        message: fallbackMessage,
        error: error.message
    });
};

// Create a new post
const createPost = async (req, res) => {
    try {
        const { title, content, category, tags, source, images } = req.body;

        if (typeof title !== "string" || !title.trim()) {
            return res.status(400).json({
                success: false,
                message: "Post title is required"
            });
        }

        if (content !== undefined && content !== null && typeof content !== "string") {
            return res.status(400).json({
                success: false,
                message: "Post content must be a string"
            });
        }

        const normalizedImages = normalizeImagesInput(images);
        if (!normalizedImages.valid) {
            return res.status(400).json({
                success: false,
                message: normalizedImages.message
            });
        }

        if (tags !== undefined && !Array.isArray(tags)) {
            return res.status(400).json({
                success: false,
                message: "Tags must be an array"
            });
        }

        if (
            source !== undefined &&
            (source === null || typeof source !== "object" || Array.isArray(source))
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid source data"
            });
        }

        const normalizedUrl = normalizeSourceUrl(source?.url);
        if (!normalizedUrl.valid) {
            return res.status(400).json({
                success: false,
                message: "Source URL must be a string"
            });
        }

        if (normalizedUrl.value) {
            const existingPost = await Post.findOne({
                userId: req.user._id,
                "source.url": normalizedUrl.value
            });

            if (existingPost) {
                return res.status(409).json({
                    success: false,
                    message: "A post with this source URL already exists",
                    data: { existingPostId: existingPost._id }
                });
            }
        }

        const post = await Post.create({
            userId: req.user._id,
            title: title.trim(),
            content: typeof content === "string" ? content.trim() : "",
            category: typeof category === "string" && category.trim()
                ? category.trim()
                : "Uncategorized",
            tags: normalizeTags(tags),
            source: {
                platform: source?.platform || "other",
                url: normalizedUrl.value
            },
            images: normalizedImages.value,
            status: "pending"
        });

        return res.status(201).json({
            success: true,
            message: "Post metadata created successfully",
            data: post
        });

    } catch (error) {
        return handleControllerError(res, error, "Failed to create post");
    }
};

// Helper: Apply shared query filters (status, category, platform, favorite)
const applyPostQueryFilters = (filter, query) => {
    if (typeof query.status === "string" && query.status.trim()) {
        filter.status = query.status.trim();
    }

    if (typeof query.category === "string" && query.category.trim()) {
        filter.category = query.category.trim();
    }

    if (typeof query.platform === "string" && query.platform.trim()) {
        filter["source.platform"] = query.platform.trim();
    }

    if (query.favorite === "true") {
        filter.isFavorite = true;
    }

    return filter;
};

// Get all posts
const getAllPosts = async (req, res) => {
    try {
        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const limit = Math.min(
            100,
            Math.max(1, parseInt(req.query.limit, 10) || 10)
        );

        const filter = applyPostQueryFilters({ userId: req.user._id }, req.query);

        const totalPosts = await Post.countDocuments(filter);

        const posts = await Post.find(filter)
            .select("-images.dataUrl")
            .sort({ createdAt: -1 })
            .skip((page - 1) * limit)
            .limit(limit);

        return res.status(200).json({
            success: true,
            count: posts.length,
            totalPosts,
            currentPage: page,
            totalPages: Math.ceil(totalPosts / limit),
            data: posts
        });

    } catch (error) {
        return handleControllerError(res, error, "Failed to retrieve posts");
    }
};

// Search posts by tags
const searchPostsByTags = async (req, res) => {
    try {
        const { tag } = req.query;

        if (typeof tag !== "string" || !tag.trim()) {
            return res.status(400).json({
                success: false,
                message: "Please provide a tag to search"
            });
        }

        const searchTags = normalizeTags(tag.split(","));

        if (searchTags.length === 0) {
            return res.status(400).json({
                success: false,
                message: "Invalid search tag"
            });
        }

        const filter = applyPostQueryFilters(
            {
                userId: req.user._id,
                tags: { $in: searchTags }
            },
            req.query
        );

        const posts = await Post.find(filter)
            .select("-images.dataUrl")
            .sort({ createdAt: -1 });

        return res.status(200).json({
            success: true,
            count: posts.length,
            data: posts
        });

    } catch (error) {
        return handleControllerError(res, error, "Failed to search posts");
    }
};

// Get a single post by ID
const getSinglePost = async (req, res) => {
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
        }).select("-images.dataUrl");

        if (!post) {
            return res.status(404).json({
                success: false,
                message: "Post not found"
            });
        }

        return res.status(200).json({
            success: true,
            data: post
        });

    } catch (error) {
        return handleControllerError(res, error, "Failed to retrieve post");
    }
};

// Update a post by ID
const updatePost = async (req, res) => {
    try {
        const { id } = req.params;

        if (!mongoose.isValidObjectId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid post ID"
            });
        }

        const allowedFields = [
            "title",
            "content",
            "category",
            "tags",
            "source",
            "images",
            "isFavorite"
        ];

        const updates = {};

        for (const field of allowedFields) {
            if (req.body[field] !== undefined) {
                updates[field] = req.body[field];
            }
        }

        if (updates.title !== undefined) {
            if (
                typeof updates.title !== "string" ||
                !updates.title.trim()
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Post title cannot be empty"
                });
            }

            updates.title = updates.title.trim();
        }

        if (updates.content !== undefined) {
            if (updates.content === null) {
                updates.content = "";
            } else if (typeof updates.content !== "string") {
                return res.status(400).json({
                    success: false,
                    message: "Post content must be a string"
                });
            } else {
                updates.content = updates.content.trim();
            }
        }

        if (updates.images !== undefined) {
            const normalizedImages = normalizeImagesInput(updates.images);
            if (!normalizedImages.valid) {
                return res.status(400).json({
                    success: false,
                    message: normalizedImages.message
                });
            }
            updates.images = normalizedImages.value;
        }

        if (updates.tags !== undefined) {
            if (!Array.isArray(updates.tags)) {
                return res.status(400).json({
                    success: false,
                    message: "Tags must be an array"
                });
            }

            updates.tags = normalizeTags(updates.tags);
        }

        if (updates.source !== undefined) {
            if (
                !updates.source ||
                typeof updates.source !== "object" ||
                Array.isArray(updates.source)
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid source data"
                });
            }

            const normalizedUrl = normalizeSourceUrl(updates.source.url);
            if (!normalizedUrl.valid) {
                return res.status(400).json({
                    success: false,
                    message: "Source URL must be a string"
                });
            }

            if (normalizedUrl.value) {
                const duplicatePost = await Post.findOne({
                    userId: req.user._id,
                    "source.url": normalizedUrl.value,
                    _id: { $ne: id }
                });

                if (duplicatePost) {
                    return res.status(409).json({
                        success: false,
                        message: "A post with this source URL already exists",
                        data: { existingPostId: duplicatePost._id }
                    });
                }
            }

            updates.source = {
                platform: updates.source.platform || "other",
                url: normalizedUrl.value
            };
        }

        const post = await Post.findOneAndUpdate(
            { _id: id, userId: req.user._id },
            { $set: updates },
            {
                returnDocument: "after",
                runValidators: true
            }
        );

        if (!post) {
            return res.status(404).json({
                success: false,
                message: "Post not found"
            });
        }

        return res.status(200).json({
            success: true,
            message: "Post updated successfully",
            data: post
        });

    } catch (error) {
        return handleControllerError(res, error, "Failed to update post");
    }
};

// Delete a post by ID (and remove its archived Google Doc / Drive files)
const deletePost = async (req, res) => {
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

        const driveFileIds = [...new Set([
            post.storage?.documentId,
            post.storage?.driveId,
            ...(post.images || []).map((img) => img?.driveFileId),
            ...(post.attachments || []).map((att) => att?.driveFileId)
        ].filter(Boolean))];

        let driveFilesDeleted = 0;
        const driveWarnings = [];

        for (const fileId of driveFileIds) {
            try {
                await deleteGoogleDocument({
                    documentId: fileId,
                    userId: req.user._id,
                    accountId: post.storage?.accountId || null
                });
                driveFilesDeleted += 1;
            } catch (driveError) {
                console.warn(`Failed to delete Google Drive file ${fileId}:`, driveError.message);
                driveWarnings.push(driveError.message);
            }
        }

        await post.deleteOne();

        return res.status(200).json({
            success: true,
            message: driveWarnings.length
                ? "Post deleted from library, but Google Drive file could not be removed"
                : "Post deleted successfully",
            data: {
                driveFilesDeleted,
                driveCleanupWarning: driveWarnings[0] || null
            }
        });
    
    } catch (error) {
        return handleControllerError(res, error, "Failed to delete post");
    }
};

// Preview metadata from a source URL for Content Capture
const previewPostUrl = async (req, res) => {
    try {
        const { url } = req.body;

        if (typeof url !== "string" || !url.trim()) {
            return res.status(400).json({
                success: false,
                message: "A source URL is required"
            });
        }

        const rawUrl = url.trim();
        let preview;

        try {
            preview = await extractUrlPreview(rawUrl);
        } catch (validationError) {
            return res.status(400).json({
                success: false,
                message: validationError.message
            });
        }

        const existingPost = await Post.findOne({
            userId: req.user._id,
            "source.url": { $in: [...new Set([rawUrl, preview.url])] }
        }).select("_id title status");

        return res.status(200).json({
            success: true,
            data: {
                ...preview,
                duplicatePost: existingPost
                    ? {
                        id: existingPost._id,
                        title: existingPost.title,
                        status: existingPost.status
                    }
                    : null
            }
        });
    } catch (error) {
        return handleControllerError(res, error, "Failed to preview URL");
    }
};

// Serve a post image from Google Drive, stored data URL, or external source URL
const getPostImage = async (req, res) => {
    try {
        const { id, imageId } = req.params;

        if (!mongoose.isValidObjectId(id) || !mongoose.isValidObjectId(imageId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid post or image ID"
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

        const image = (post.images || []).find(
            (item) => item._id && item._id.toString() === imageId
        );

        if (!image) {
            return res.status(404).json({
                success: false,
                message: "Image not found"
            });
        }

        if (image.driveFileId) {
            try {
                const buffer = await getGoogleDriveFileBuffer({
                    fileId: image.driveFileId,
                    userId: req.user._id,
                    accountId: post.storage?.accountId || null
                });
                res.set("Content-Type", image.mimeType || "image/jpeg");
                res.set("Cache-Control", "private, max-age=3600");
                return res.send(buffer);
            } catch (driveError) {
                console.warn("Drive image read failed, falling back:", driveError.message);
            }
        }

        if (image.dataUrl) {
            const parsed = parseDataUrlImage(image.dataUrl);
            if (parsed) {
                res.set("Content-Type", parsed.mimeType);
                res.set("Cache-Control", "private, max-age=3600");
                return res.send(parsed.buffer);
            }
        }

        if (image.url) {
            try {
                const asset = await fetchImageAsset(image.url);
                res.set("Content-Type", asset.mimeType || image.mimeType || "image/jpeg");
                res.set("Cache-Control", "private, max-age=3600");
                return res.send(asset.buffer);
            } catch (urlError) {
                console.warn("Remote image fetch failed:", urlError.message);
            }
        }

        return res.status(404).json({
            success: false,
            message: "Image source unavailable"
        });
    } catch (error) {
        return handleControllerError(res, error, "Failed to load post image");
    }
};

module.exports = {
    previewPostUrl,
    createPost,
    getAllPosts,
    searchPostsByTags,
    getSinglePost,
    updatePost,
    deletePost,
    getPostImage,
    normalizeImagesInput,
    parseDataUrlImage
};