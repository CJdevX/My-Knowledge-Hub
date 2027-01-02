const crypto = require("crypto");
const { Readable } = require("stream");
const { google } = require("googleapis");
const { createGoogleClient } = require("./googleAuthService");
const {
    ensureKnowledgeHubFoldersWithAuth,
    listFolderFiles
} = require("./googleDriveService");
const { normalizeTags } = require("../utils/normalizeTags");

const INDEX_FILE_NAME = "knowledgehub.json";
const CURRENT_SCHEMA_VERSION = 1;

const indexQueues = new Map();

const getQueueKey = (userId, accountId) => `${userId}:${accountId || "primary"}`;

const withIndexLock = (userId, accountId, fn) => {
    const key = getQueueKey(userId, accountId);
    const previous = indexQueues.get(key) || Promise.resolve();
    const run = previous.then(() => fn());
    indexQueues.set(
        key,
        run.catch(() => {})
    );
    return run;
};

const createEmptyIndex = () => ({
    schemaVersion: CURRENT_SCHEMA_VERSION,
    lastUpdated: new Date().toISOString(),
    posts: []
});

const sanitizePostRecord = (record = {}) => ({
    id: String(record.id || `post_${crypto.randomBytes(8).toString("hex")}`),
    title: String(record.title || "Untitled").trim(),
    sourceType: String(record.sourceType || "other").trim().toLowerCase(),
    sourceUrl: record.sourceUrl ? String(record.sourceUrl).trim() : null,
    tags: normalizeTags(record.tags || []),
    googleDocId: record.googleDocId ? String(record.googleDocId) : "",
    imageFileIds: Array.isArray(record.imageFileIds)
        ? [...new Set(record.imageFileIds.filter((id) => typeof id === "string" && id.trim()))]
        : [],
    attachmentFileIds: Array.isArray(record.attachmentFileIds)
        ? [...new Set(record.attachmentFileIds.filter((id) => typeof id === "string" && id.trim()))]
        : [],
    isFavorite: Boolean(record.isFavorite),
    createdAt: record.createdAt || new Date().toISOString(),
    updatedAt: record.updatedAt || new Date().toISOString()
});

const validateIndexShape = (parsed) => {
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.posts)) {
        return null;
    }

    return {
        schemaVersion: Number(parsed.schemaVersion) || CURRENT_SCHEMA_VERSION,
        lastUpdated: parsed.lastUpdated || new Date().toISOString(),
        posts: parsed.posts.map(sanitizePostRecord)
    };
};

const findIndexFileInAppData = async (drive) => {
    const res = await drive.files.list({
        spaces: "appDataFolder",
        q: `name = '${INDEX_FILE_NAME}' and trashed = false`,
        fields: "files(id, name, modifiedTime)",
        pageSize: 1
    });

    return res.data?.files?.[0] || null;
};

const writeIndexFileInAppData = async ({ drive, fileId = null, indexData }) => {
    const payload = JSON.stringify(
        {
            schemaVersion: CURRENT_SCHEMA_VERSION,
            lastUpdated: new Date().toISOString(),
            posts: indexData.posts.map(sanitizePostRecord)
        },
        null,
        2
    );

    const media = {
        mimeType: "application/json",
        body: Readable.from(Buffer.from(payload, "utf8"))
    };

    if (fileId) {
        await drive.files.update({
            fileId,
            media,
            fields: "id, modifiedTime"
        });
        return fileId;
    }

    const created = await drive.files.create({
        requestBody: {
            name: INDEX_FILE_NAME,
            parents: ["appDataFolder"],
            mimeType: "application/json"
        },
        media,
        fields: "id"
    });

    if (!created.data?.id) {
        throw new Error(`Failed to create ${INDEX_FILE_NAME} in appDataFolder`);
    }

    return created.data.id;
};

const rebuildIndexWithAuth = async ({ auth, userId, accountId }) => {
    const drive = google.drive({ version: "v3", auth });
    const folders = await ensureKnowledgeHubFoldersWithAuth({
        auth,
        userId,
        accountId
    });

    const driveFiles = await listFolderFiles({ drive, folderId: folders.rootFolderId });

    const attachmentsByPostId = new Map();
    for (const att of driveFiles) {
        if (att.mimeType === "application/vnd.google-apps.document") continue;
        const pid = att.appProperties?.postId;
        if (pid) {
            if (!attachmentsByPostId.has(pid)) attachmentsByPostId.set(pid, []);
            attachmentsByPostId.get(pid).push(att.id);
        }
    }

    const recoveredPosts = driveFiles
        .filter((file) => file.mimeType === "application/vnd.google-apps.document")
        .map((doc) => {
            const props = doc.appProperties || {};
            const postId = props.postId || `post_${doc.id.slice(0, 12)}`;
            let parsedTags = [];
            if (props.tags) {
                try {
                    parsedTags = normalizeTags(JSON.parse(props.tags));
                } catch {
                    parsedTags = normalizeTags(props.tags);
                }
            }

            return sanitizePostRecord({
                id: postId,
                title: doc.name || "Recovered Post",
                sourceType: props.sourceType || "other",
                sourceUrl: props.sourceUrl || null,
                tags: parsedTags,
                googleDocId: doc.id,
                imageFileIds: [],
                attachmentFileIds: attachmentsByPostId.get(postId) || [],
                createdAt: doc.createdTime || new Date().toISOString(),
                updatedAt: doc.modifiedTime || new Date().toISOString()
            });
        });

    const existingFile = await findIndexFileInAppData(drive);
    const rebuilt = {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        lastUpdated: new Date().toISOString(),
        posts: recoveredPosts
    };

    await writeIndexFileInAppData({
        drive,
        fileId: existingFile?.id || null,
        indexData: rebuilt
    });

    return rebuilt;
};

const readIndexWithAuth = async ({ auth, userId, accountId }) => {
    const drive = google.drive({ version: "v3", auth });
    const existingFile = await findIndexFileInAppData(drive);

    if (!existingFile) {
        const empty = createEmptyIndex();
        const fileId = await writeIndexFileInAppData({ drive, indexData: empty });
        return { fileId, indexData: empty };
    }

    try {
        const mediaRes = await drive.files.get(
            { fileId: existingFile.id, alt: "media" },
            { responseType: "text" }
        );

        const rawText = typeof mediaRes.data === "string"
            ? mediaRes.data
            : JSON.stringify(mediaRes.data);
        const parsed = validateIndexShape(JSON.parse(rawText));

        if (!parsed) {
            throw new Error(`${INDEX_FILE_NAME} has invalid structure`);
        }

        return { fileId: existingFile.id, indexData: parsed };
    } catch (error) {
        console.warn(`Recovering ${INDEX_FILE_NAME} after read/parse error:`, error.message);
        const rebuilt = await rebuildIndexWithAuth({ auth, userId, accountId });
        const refreshedFile = await findIndexFileInAppData(drive);
        return { fileId: refreshedFile?.id || existingFile.id, indexData: rebuilt };
    }
};

const readIndex = async ({ userId, accountId = null }) => {
    const { auth, account } = await createGoogleClient({ userId, accountId });
    const { indexData } = await readIndexWithAuth({
        auth,
        userId,
        accountId: account._id
    });
    return indexData;
};

const addPostRecord = ({ userId, accountId = null, record }) =>
    withIndexLock(userId, accountId, async () => {
        const { auth, account } = await createGoogleClient({ userId, accountId });
        const drive = google.drive({ version: "v3", auth });
        const { fileId, indexData } = await readIndexWithAuth({
            auth,
            userId,
            accountId: account._id
        });

        const now = new Date().toISOString();
        const newRecord = sanitizePostRecord({
            ...record,
            createdAt: record.createdAt || now,
            updatedAt: now
        });

        if (newRecord.sourceUrl) {
            const duplicate = indexData.posts.find(
                (p) => p.sourceUrl && p.sourceUrl === newRecord.sourceUrl
            );
            if (duplicate) {
                const err = new Error("A post with this source URL already exists");
                err.status = 409;
                err.existingPostId = duplicate.id;
                throw err;
            }
        }

        const nextIndex = {
            ...indexData,
            posts: [newRecord, ...indexData.posts]
        };

        await writeIndexFileInAppData({ drive, fileId, indexData: nextIndex });
        return newRecord;
    });

const updatePostRecord = ({ userId, accountId = null, postId, updates }) =>
    withIndexLock(userId, accountId, async () => {
        const { auth, account } = await createGoogleClient({ userId, accountId });
        const drive = google.drive({ version: "v3", auth });
        const { fileId, indexData } = await readIndexWithAuth({
            auth,
            userId,
            accountId: account._id
        });

        const idx = indexData.posts.findIndex((p) => p.id === String(postId));
        if (idx === -1) {
            return null;
        }

        const current = indexData.posts[idx];
        const merged = sanitizePostRecord({
            ...current,
            ...updates,
            id: current.id,
            createdAt: current.createdAt,
            updatedAt: new Date().toISOString()
        });

        const nextPosts = [...indexData.posts];
        nextPosts[idx] = merged;

        await writeIndexFileInAppData({
            drive,
            fileId,
            indexData: { ...indexData, posts: nextPosts }
        });

        return merged;
    });

const deletePostRecord = ({ userId, accountId = null, postId }) =>
    withIndexLock(userId, accountId, async () => {
        const { auth, account } = await createGoogleClient({ userId, accountId });
        const drive = google.drive({ version: "v3", auth });
        const { fileId, indexData } = await readIndexWithAuth({
            auth,
            userId,
            accountId: account._id
        });

        const target = indexData.posts.find((p) => p.id === String(postId));
        if (!target) {
            return null;
        }

        const nextPosts = indexData.posts.filter((p) => p.id !== String(postId));
        await writeIndexFileInAppData({
            drive,
            fileId,
            indexData: { ...indexData, posts: nextPosts }
        });

        return target;
    });

const findPostById = async ({ userId, accountId = null, postId }) => {
    const indexData = await readIndex({ userId, accountId });
    return indexData.posts.find((p) => p.id === String(postId)) || null;
};

const findPostBySourceUrl = async ({ userId, accountId = null, sourceUrl }) => {
    if (!sourceUrl) return null;
    const indexData = await readIndex({ userId, accountId });
    return indexData.posts.find((p) => p.sourceUrl === String(sourceUrl).trim()) || null;
};

/**
 * Tag-only search against the appDataFolder JSON index.
 * Default matchMode is "OR" (matches any provided tag); pass "AND" to require all tags.
 */
const filterPostsByTags = (posts = [], tags = [], matchMode = "OR") => {
    const searchTags = normalizeTags(tags);
    if (searchTags.length === 0) {
        return [];
    }

    const useAnd = String(matchMode).toUpperCase() === "AND";

    return posts.filter((post) => {
        const postTags = normalizeTags(post.tags || []);
        if (postTags.length === 0) return false;
        return useAnd
            ? searchTags.every((t) => postTags.includes(t))
            : searchTags.some((t) => postTags.includes(t));
    });
};

const searchPostsByTags = async ({ userId, accountId = null, tags, matchMode = "OR" }) => {
    const indexData = await readIndex({ userId, accountId });
    return filterPostsByTags(indexData.posts, tags, matchMode);
};

const rebuildIndexFromDrive = ({ userId, accountId = null }) =>
    withIndexLock(userId, accountId, async () => {
        const { auth, account } = await createGoogleClient({ userId, accountId });
        return rebuildIndexWithAuth({
            auth,
            userId,
            accountId: account._id
        });
    });

const deleteAllAppDataFilesWithAuth = async ({ auth }) => {
    const drive = google.drive({ version: "v3", auth });
    const res = await drive.files.list({
        spaces: "appDataFolder",
        fields: "files(id, name)",
        pageSize: 100
    });

    const files = res.data?.files || [];
    for (const file of files) {
        await drive.files.delete({ fileId: file.id });
    }
    return files.length;
};

module.exports = {
    INDEX_FILE_NAME,
    CURRENT_SCHEMA_VERSION,
    sanitizePostRecord,
    filterPostsByTags,
    readIndex,
    addPostRecord,
    updatePostRecord,
    deletePostRecord,
    findPostById,
    findPostBySourceUrl,
    searchPostsByTags,
    rebuildIndexFromDrive,
    deleteAllAppDataFilesWithAuth
};
