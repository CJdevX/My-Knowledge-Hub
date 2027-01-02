const { extractUrlPreview } = require("../services/urlPreviewService");
const { formatGoogleAuthError } = require("../services/googleAuthService");
const {
    listPosts,
    createAndSavePost,
    getPostDetails,
    updatePostAndDoc,
    deletePostAndDriveFiles
} = require("../services/postService");
const {
    findPostBySourceUrl,
    searchPostsByTags: searchIndexByTags
} = require("../services/indexService");
const { formatPostForApi } = require("../services/postService");
const { normalizeTags } = require("../utils/normalizeTags");
const { normalizeSourceUrl, isSafeId } = require("../utils/validators");

const handlePostError = (res, error, fallbackMessage) => {
    const status = error?.status || (/No active Google account|refresh token missing/i.test(error?.message || "") ? 400 : 500);
    return res.status(status).json({
        success: false,
        message: formatGoogleAuthError(error) || fallbackMessage,
        ...(error?.existingPostId ? { data: { existingPostId: error.existingPostId } } : {})
    });
};

// POST /api/posts/preview
const previewPostUrl = async (req, res) => {
    try {
        const { url } = req.body || {};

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

        let duplicatePost = null;
        try {
            const match =
                (await findPostBySourceUrl({ userId: req.user._id, sourceUrl: preview.url })) ||
                (await findPostBySourceUrl({ userId: req.user._id, sourceUrl: rawUrl }));

            if (match) {
                duplicatePost = {
                    id: match.id,
                    title: match.title,
                    status: "archived"
                };
            }
        } catch {
            // If Google Drive is not connected yet, skip duplicate lookup silently during preview
        }

        return res.status(200).json({
            success: true,
            data: {
                ...preview,
                duplicatePost
            }
        });
    } catch (error) {
        return handlePostError(res, error, "Failed to preview URL");
    }
};

// POST /api/posts
const createPost = async (req, res) => {
    try {
        const {
            title,
            content,
            sourceType,
            source,
            tags,
            images = [],
            attachments = [],
            accountId = null
        } = req.body || {};

        if (typeof title !== "string" || !title.trim()) {
            return res.status(400).json({
                success: false,
                message: "Post title is required"
            });
        }

        if (typeof content !== "string" || !content.trim()) {
            return res.status(400).json({
                success: false,
                message: "Post content is required"
            });
        }

        const rawSourceUrl = source?.url ?? req.body?.sourceUrl ?? null;
        const normalizedUrl = normalizeSourceUrl(rawSourceUrl);
        if (!normalizedUrl.valid) {
            return res.status(400).json({
                success: false,
                message: "Source URL must be a valid HTTP or HTTPS URL"
            });
        }

        const resolvedSourceType = String(sourceType || source?.platform || "other")
            .trim()
            .toLowerCase();

        const created = await createAndSavePost({
            userId: req.user._id,
            accountId,
            title,
            content,
            sourceType: resolvedSourceType,
            sourceUrl: normalizedUrl.value,
            tags: normalizeTags(tags),
            images: Array.isArray(images) ? images : [],
            attachments: Array.isArray(attachments) ? attachments : []
        });

        return res.status(201).json({
            success: true,
            message: "Post saved to Google Drive successfully",
            data: created
        });
    } catch (error) {
        return handlePostError(res, error, "Failed to save post");
    }
};

// GET /api/posts
const getAllPosts = async (req, res) => {
    try {
        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
        const sourceType = typeof req.query.platform === "string"
            ? req.query.platform.trim()
            : typeof req.query.sourceType === "string"
                ? req.query.sourceType.trim()
                : "";
        const favorite = req.query.favorite === "true";
        const sort = req.query.sort === "oldest" ? "oldest" : "newest";

        const result = await listPosts({
            userId: req.user._id,
            page,
            limit,
            sourceType,
            favorite,
            sort
        });

        return res.status(200).json({
            success: true,
            count: result.posts.length,
            totalPosts: result.totalPosts,
            currentPage: result.currentPage,
            totalPages: result.totalPages,
            data: result.posts
        });
    } catch (error) {
        return handlePostError(res, error, "Failed to retrieve posts");
    }
};

// GET /api/posts/search?tag=... (tags-only search)
const searchPostsByTags = async (req, res) => {
    try {
        const rawTag = req.query.tag ?? req.body?.tag ?? req.body?.tags;
        const matchMode = req.query.mode || req.body?.mode || "OR";
        const tags = normalizeTags(rawTag);

        if (tags.length === 0) {
            return res.status(400).json({
                success: false,
                message: "Please provide at least one valid tag to search"
            });
        }

        let matches = await searchIndexByTags({
            userId: req.user._id,
            tags,
            matchMode
        });

        if (typeof req.query.platform === "string" && req.query.platform.trim()) {
            const p = req.query.platform.trim().toLowerCase();
            matches = matches.filter((m) => m.sourceType === p);
        }
        if (req.query.favorite === "true") {
            matches = matches.filter((m) => Boolean(m.isFavorite));
        }
        if (req.query.sort === "oldest") {
            matches.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
        } else {
            matches.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        }

        return res.status(200).json({
            success: true,
            count: matches.length,
            data: matches.map(formatPostForApi)
        });
    } catch (error) {
        return handlePostError(res, error, "Failed to search posts");
    }
};

// GET /api/posts/:id
const getSinglePost = async (req, res) => {
    try {
        const { id } = req.params;
        if (!isSafeId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid post ID"
            });
        }

        const details = await getPostDetails({
            userId: req.user._id,
            postId: id
        });

        if (!details) {
            return res.status(404).json({
                success: false,
                message: "Post not found"
            });
        }

        return res.status(200).json({
            success: true,
            data: {
                ...details.post,
                docContent: details.doc
            }
        });
    } catch (error) {
        return handlePostError(res, error, "Failed to retrieve post");
    }
};

// PUT /api/posts/:id
const updatePost = async (req, res) => {
    try {
        const { id } = req.params;
        if (!isSafeId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid post ID"
            });
        }

        const { title, content, tags, source, sourceType, sourceUrl, isFavorite } = req.body || {};

        if (title !== undefined && (typeof title !== "string" || !title.trim())) {
            return res.status(400).json({
                success: false,
                message: "Post title cannot be empty"
            });
        }

        const normalizedUrl = sourceUrl !== undefined || source?.url !== undefined
            ? normalizeSourceUrl(source?.url ?? sourceUrl)
            : { valid: true, value: undefined };

        if (!normalizedUrl.valid) {
            return res.status(400).json({
                success: false,
                message: "Source URL must be a valid HTTP or HTTPS URL"
            });
        }

        const updated = await updatePostAndDoc({
            userId: req.user._id,
            postId: id,
            updates: {
                ...(title !== undefined ? { title } : {}),
                ...(content !== undefined ? { content } : {}),
                ...(tags !== undefined ? { tags } : {}),
                ...(sourceType !== undefined || source?.platform !== undefined
                    ? { sourceType: String(sourceType || source.platform).toLowerCase() }
                    : {}),
                ...(normalizedUrl.value !== undefined ? { sourceUrl: normalizedUrl.value } : {}),
                ...(isFavorite !== undefined ? { isFavorite } : {})
            }
        });

        if (!updated) {
            return res.status(404).json({
                success: false,
                message: "Post not found"
            });
        }

        return res.status(200).json({
            success: true,
            message: "Post updated successfully",
            data: updated
        });
    } catch (error) {
        return handlePostError(res, error, "Failed to update post");
    }
};

// DELETE /api/posts/:id
const deletePost = async (req, res) => {
    try {
        const { id } = req.params;
        if (!isSafeId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid post ID"
            });
        }

        const result = await deletePostAndDriveFiles({
            userId: req.user._id,
            postId: id
        });

        if (!result) {
            return res.status(404).json({
                success: false,
                message: "Post not found"
            });
        }

        return res.status(200).json({
            success: true,
            message: "Post deleted from Google Drive and index",
            data: result
        });
    } catch (error) {
        return handlePostError(res, error, "Failed to delete post");
    }
};

module.exports = {
    previewPostUrl,
    createPost,
    getAllPosts,
    searchPostsByTags,
    getSinglePost,
    updatePost,
    deletePost
};
