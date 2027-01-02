const crypto = require("crypto");
const { fetchImageAsset } = require("./urlPreviewService");
const {
    createGoogleDocument,
    updateGoogleDocumentContent,
    getGoogleDocumentContent
} = require("./googleDocsService");
const { deleteDriveFile } = require("./googleDriveService");
const {
    readIndex,
    addPostRecord,
    updatePostRecord,
    deletePostRecord,
    findPostById
} = require("./indexService");
const { uploadPostAsset, parseBase64DataUrl } = require("./fileService");
const { normalizeTags } = require("../utils/normalizeTags");

const formatPostForApi = (record) => ({
    ...record,
    _id: record.id,
    source: {
        platform: record.sourceType || "other",
        url: record.sourceUrl || null
    },
    storage: {
        provider: "google_drive",
        documentId: record.googleDocId || null,
        documentUrl: record.googleDocId
            ? `https://docs.google.com/document/d/${record.googleDocId}/edit`
            : null
    },
    status: record.googleDocId ? "archived" : "pending"
});

const listPosts = async ({
    userId,
    accountId = null,
    page = 1,
    limit = 20,
    sourceType = "",
    favorite = false,
    sort = "newest"
}) => {
    const indexData = await readIndex({ userId, accountId });
    let items = [...indexData.posts];

    if (sourceType) {
        items = items.filter((p) => p.sourceType === sourceType.toLowerCase());
    }
    if (favorite) {
        items = items.filter((p) => Boolean(p.isFavorite));
    }

    items.sort((a, b) => {
        const diff = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        return sort === "oldest" ? -diff : diff;
    });

    const totalPosts = items.length;
    const totalPages = Math.max(1, Math.ceil(totalPosts / limit));
    const start = (page - 1) * limit;
    const sliced = items.slice(start, start + limit).map(formatPostForApi);

    return {
        posts: sliced,
        totalPosts,
        currentPage: page,
        totalPages
    };
};

const createAndSavePost = async ({
    userId,
    accountId = null,
    title,
    content,
    sourceType = "other",
    sourceUrl = null,
    tags = [],
    images = [],
    attachments = []
}) => {
    const postId = `post_${crypto.randomBytes(8).toString("hex")}`;
    const normalizedTags = normalizeTags(tags);

    // Check duplicate sourceUrl before creating any Drive files
    if (sourceUrl) {
        const existingIndex = await readIndex({ userId, accountId });
        const duplicate = existingIndex.posts.find(
            (p) => p.sourceUrl && p.sourceUrl === sourceUrl
        );
        if (duplicate) {
            const err = new Error("A post with this source URL already exists");
            err.status = 409;
            err.existingPostId = duplicate.id;
            throw err;
        }
    }

    const uploadedAttachmentIds = [];
    let createdDocId = null;

    try {
        // 1. Prepare image buffers for direct inline embedding inside the Google Doc (not saved separately)
        const docImages = [];
        for (let idx = 0; idx < images.length; idx += 1) {
            const img = images[idx];
            let buffer = null;
            let mimeType = img.mimeType || "";
            let fileName = img.fileName || `post-image-${idx + 1}.jpg`;

            try {
                if (img.dataUrl) {
                    const parsed = parseBase64DataUrl(img.dataUrl);
                    if (parsed) {
                        buffer = parsed.buffer;
                        mimeType = parsed.mimeType;
                    }
                } else if (img.url) {
                    const asset = await fetchImageAsset(img.url);
                    buffer = asset.buffer;
                    mimeType = asset.mimeType;
                    fileName = img.fileName || asset.fileName;
                }
            } catch (imageError) {
                console.warn("Image fetch for Google Docs embed skipped:", imageError.message);
            }

            docImages.push({
                markerId: img.markerId || String(idx + 1),
                url: img.url || "",
                buffer,
                mimeType,
                fileName
            });
        }

        // 2. Upload attachments to KnowledgeHub/Attachments
        for (const att of attachments) {
            if (att.fileId) {
                uploadedAttachmentIds.push(att.fileId);
                continue;
            }
            const uploaded = await uploadPostAsset({
                dataUrl: att.dataUrl,
                url: att.url,
                fileName: att.fileName,
                mimeType: att.mimeType,
                targetFolder: "attachments",
                postId,
                userId,
                accountId
            });
            uploadedAttachmentIds.push(uploaded.fileId);
        }

        // 3. Create Google Doc in KnowledgeHub/Posts (with embedded inline images)
        const createdDoc = await createGoogleDocument({
            title: title.trim(),
            content: content.trim(),
            sourceUrl: sourceUrl || "",
            sourceType,
            tags: normalizedTags,
            postId,
            images: docImages,
            userId,
            accountId
        });
        createdDocId = createdDoc.documentId;

        // 4. Persist metadata in appDataFolder/knowledgehub.json
        const savedRecord = await addPostRecord({
            userId,
            accountId,
            record: {
                id: postId,
                title: title.trim(),
                sourceType,
                sourceUrl,
                tags: normalizedTags,
                googleDocId: createdDoc.documentId,
                imageFileIds: [],
                attachmentFileIds: uploadedAttachmentIds,
                isFavorite: false
            }
        });

        return formatPostForApi(savedRecord);
    } catch (error) {
        // Roll back partial Drive creations so failed saves leave no orphans
        const idsToCleanup = [
            ...(createdDocId ? [createdDocId] : []),
            ...uploadedAttachmentIds
        ];
        for (const fileId of idsToCleanup) {
            await deleteDriveFile({ fileId, userId, accountId }).catch((cleanupErr) => {
                console.warn(`Rollback cleanup skipped for ${fileId}:`, cleanupErr.message);
            });
        }
        throw error;
    }
};

const getPostDetails = async ({ userId, accountId = null, postId }) => {
    const record = await findPostById({ userId, accountId, postId });
    if (!record) {
        return null;
    }

    let doc = null;
    if (record.googleDocId) {
        doc = await getGoogleDocumentContent({
            documentId: record.googleDocId,
            userId,
            accountId
        });
    }

    return {
        post: formatPostForApi(record),
        doc
    };
};

const updatePostAndDoc = async ({ userId, accountId = null, postId, updates }) => {
    const existing = await findPostById({ userId, accountId, postId });
    if (!existing) {
        return null;
    }

    const updatedRecord = await updatePostRecord({
        userId,
        accountId,
        postId,
        updates: {
            ...(updates.title !== undefined ? { title: updates.title.trim() } : {}),
            ...(updates.tags !== undefined ? { tags: normalizeTags(updates.tags) } : {}),
            ...(updates.sourceType !== undefined ? { sourceType: updates.sourceType } : {}),
            ...(updates.sourceUrl !== undefined ? { sourceUrl: updates.sourceUrl } : {}),
            ...(updates.isFavorite !== undefined ? { isFavorite: Boolean(updates.isFavorite) } : {})
        }
    });

    if (existing.googleDocId && (updates.title !== undefined || updates.content !== undefined)) {
        await updateGoogleDocumentContent({
            documentId: existing.googleDocId,
            title: updatedRecord.title,
            content: updates.content,
            sourceUrl: updatedRecord.sourceUrl || "",
            userId,
            accountId
        });
    }

    return formatPostForApi(updatedRecord);
};

const deletePostAndDriveFiles = async ({ userId, accountId = null, postId }) => {
    const existing = await findPostById({ userId, accountId, postId });
    if (!existing) {
        return null;
    }

    const fileIds = [
        ...(existing.googleDocId ? [existing.googleDocId] : []),
        ...(existing.imageFileIds || []),
        ...(existing.attachmentFileIds || [])
    ];

    for (const fileId of fileIds) {
        await deleteDriveFile({ fileId, userId, accountId });
    }

    await deletePostRecord({ userId, accountId, postId });
    return { deletedId: existing.id, deletedDriveFiles: fileIds.length };
};

module.exports = {
    formatPostForApi,
    listPosts,
    createAndSavePost,
    getPostDetails,
    updatePostAndDoc,
    deletePostAndDriveFiles
};
