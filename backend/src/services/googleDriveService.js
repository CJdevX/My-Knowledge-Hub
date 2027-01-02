const { Readable } = require("stream");
const { google } = require("googleapis");
const { createGoogleClient } = require("./googleAuthService");

const FOLDER_MIME_TYPE = "application/vnd.google-apps.folder";
const ROOT_FOLDER_NAME = "KnowledgeHub";

const folderCache = new Map();

const getCacheKey = (userId, accountId) => `${userId}:${accountId || "primary"}`;

const clearFolderCache = (userId, accountId = null) => {
    if (!userId) return;
    if (accountId) {
        folderCache.delete(getCacheKey(userId, accountId));
        return;
    }
    const prefix = `${userId}:`;
    for (const key of folderCache.keys()) {
        if (key.startsWith(prefix)) {
            folderCache.delete(key);
        }
    }
};

const escapeDriveQueryValue = (value) =>
    String(value).replace(/\\/g, "\\\\").replace(/'/g, "\\'");

const findOrCreateFolder = async ({ drive, name, parentId = "root" }) => {
    const escapedName = escapeDriveQueryValue(name);
    const escapedParent = escapeDriveQueryValue(parentId);
    const q = [
        `name = '${escapedName}'`,
        `mimeType = '${FOLDER_MIME_TYPE}'`,
        `'${escapedParent}' in parents`,
        "trashed = false"
    ].join(" and ");

    const listRes = await drive.files.list({
        q,
        spaces: "drive",
        fields: "files(id, name)",
        pageSize: 1
    });

    const existing = listRes.data?.files?.[0];
    if (existing?.id) {
        return existing.id;
    }

    const createRes = await drive.files.create({
        requestBody: {
            name,
            mimeType: FOLDER_MIME_TYPE,
            parents: [parentId]
        },
        fields: "id, name"
    });

    if (!createRes.data?.id) {
        throw new Error(`Failed to create Google Drive folder: ${name}`);
    }

    return createRes.data.id;
};

const ensureKnowledgeHubFoldersWithAuth = async ({ auth, userId, accountId }) => {
    const cacheKey = getCacheKey(userId, accountId);
    const cached = folderCache.get(cacheKey);
    const drive = google.drive({ version: "v3", auth });

    if (cached) {
        try {
            const check = await drive.files.get({
                fileId: cached.rootFolderId,
                fields: "id, trashed"
            });
            if (check.data?.id && !check.data.trashed) {
                return cached;
            }
        } catch {
            folderCache.delete(cacheKey);
        }
    }

    const rootFolderId = await findOrCreateFolder({
        drive,
        name: ROOT_FOLDER_NAME,
        parentId: "root"
    });

    const folders = {
        rootFolderId,
        postsFolderId: rootFolderId,
        attachmentsFolderId: rootFolderId
    };

    folderCache.set(cacheKey, folders);
    return folders;
};

const ensureKnowledgeHubFolders = async ({ userId, accountId = null }) => {
    const { auth, account } = await createGoogleClient({ userId, accountId });
    const folders = await ensureKnowledgeHubFoldersWithAuth({
        auth,
        userId,
        accountId: account._id
    });
    return {
        ...folders,
        accountId: account._id
    };
};

const listFolderFiles = async ({ drive, folderId }) => {
    const files = [];
    let pageToken = undefined;

    do {
        const res = await drive.files.list({
            q: `'${escapeDriveQueryValue(folderId)}' in parents and trashed = false`,
            spaces: "drive",
            fields: "nextPageToken, files(id, name, mimeType, webViewLink, appProperties, createdTime, modifiedTime)",
            pageSize: 100,
            pageToken
        });

        if (Array.isArray(res.data?.files)) {
            files.push(...res.data.files);
        }
        pageToken = res.data?.nextPageToken;
    } while (pageToken);

    return files;
};

const verifyFileInKnowledgeHub = async ({ drive, fileId, folders }) => {
    const meta = await drive.files.get({
        fileId,
        fields: "id, name, mimeType, parents, webViewLink, trashed"
    });

    const file = meta.data;
    if (!file?.id || file.trashed) {
        throw new Error("File not found in Google Drive");
    }

    const allowedParents = new Set([folders.rootFolderId]);

    const parents = Array.isArray(file.parents) ? file.parents : [];
    const belongsToKnowledgeHub = parents.some((parentId) => allowedParents.has(parentId));

    if (!belongsToKnowledgeHub) {
        throw new Error("Access denied: file is outside the KnowledgeHub folder");
    }

    return file;
};

const uploadFileToFolder = async ({
    buffer,
    fileName,
    mimeType,
    targetFolder = "images",
    appProperties = {},
    userId,
    accountId = null
}) => {
    if (!Buffer.isBuffer(buffer) || !buffer.length) {
        throw new Error("File buffer is required");
    }

    const { auth, account } = await createGoogleClient({ userId, accountId });
    const drive = google.drive({ version: "v3", auth });
    const folders = await ensureKnowledgeHubFoldersWithAuth({
        auth,
        userId,
        accountId: account._id
    });

    const folderId = folders.rootFolderId;

    const response = await drive.files.create({
        requestBody: {
            name: fileName,
            mimeType,
            parents: [folderId],
            ...(Object.keys(appProperties).length > 0 ? { appProperties } : {})
        },
        media: {
            mimeType,
            body: Readable.from(buffer)
        },
        fields: "id, name, mimeType, webViewLink"
    });

    if (!response.data?.id) {
        throw new Error("Google Drive file upload failed");
    }

    return {
        fileId: response.data.id,
        fileName: response.data.name || fileName,
        mimeType: response.data.mimeType || mimeType,
        webViewLink:
            response.data.webViewLink ||
            `https://drive.google.com/file/d/${response.data.id}/view`,
        accountId: account._id
    };
};

const getDriveFileContent = async ({ fileId, userId, accountId = null }) => {
    if (!fileId) {
        throw new Error("File ID is required");
    }

    const { auth, account } = await createGoogleClient({ userId, accountId });
    const drive = google.drive({ version: "v3", auth });
    const folders = await ensureKnowledgeHubFoldersWithAuth({
        auth,
        userId,
        accountId: account._id
    });

    const metadata = await verifyFileInKnowledgeHub({ drive, fileId, folders });
    const mediaRes = await drive.files.get(
        { fileId, alt: "media" },
        { responseType: "arraybuffer" }
    );

    return {
        fileId: metadata.id,
        fileName: metadata.name,
        mimeType: metadata.mimeType || "application/octet-stream",
        webViewLink: metadata.webViewLink || `https://drive.google.com/file/d/${metadata.id}/view`,
        buffer: Buffer.from(mediaRes.data)
    };
};

const deleteDriveFile = async ({ fileId, userId, accountId = null }) => {
    if (!fileId) {
        return false;
    }

    const { auth, account } = await createGoogleClient({ userId, accountId });
    const drive = google.drive({ version: "v3", auth });
    const folders = await ensureKnowledgeHubFoldersWithAuth({
        auth,
        userId,
        accountId: account._id
    });

    try {
        await verifyFileInKnowledgeHub({ drive, fileId, folders });
        await drive.files.delete({ fileId });
        return true;
    } catch (error) {
        const status = error?.code || error?.response?.status;
        if (status === 404 || /File not found/i.test(error.message)) {
            return false;
        }
        throw error;
    }
};

const moveFileToFolder = async ({ auth, fileId, targetFolderId }) => {
    const drive = google.drive({ version: "v3", auth });
    const meta = await drive.files.get({
        fileId,
        fields: "parents"
    });
    const previousParents = (meta.data?.parents || []).join(",");

    await drive.files.update({
        fileId,
        addParents: targetFolderId,
        ...(previousParents ? { removeParents: previousParents } : {}),
        fields: "id, parents"
    });
};

const deleteKnowledgeHubFolderWithAuth = async ({ auth, userId, accountId }) => {
    const drive = google.drive({ version: "v3", auth });
    const q = [
        `name = '${escapeDriveQueryValue(ROOT_FOLDER_NAME)}'`,
        `mimeType = '${FOLDER_MIME_TYPE}'`,
        "'root' in parents",
        "trashed = false"
    ].join(" and ");

    const rootSearch = await drive.files.list({
        q,
        spaces: "drive",
        fields: "files(id, name)",
        pageSize: 10
    });

    const rootFolders = rootSearch.data?.files || [];
    if (rootFolders.length === 0) {
        clearFolderCache(userId, accountId);
        return { deletedFilesCount: 0, folderFound: false };
    }

    let deletedFilesCount = 0;

    const deleteFolderRecursively = async (folderId) => {
        const children = await listFolderFiles({ drive, folderId });
        for (const child of children) {
            if (child.mimeType === FOLDER_MIME_TYPE) {
                await deleteFolderRecursively(child.id);
            } else {
                await drive.files.delete({ fileId: child.id });
                deletedFilesCount += 1;
            }
        }
        await drive.files.delete({ fileId: folderId });
        deletedFilesCount += 1;
    };

    for (const rootFolder of rootFolders) {
        await deleteFolderRecursively(rootFolder.id);
    }

    clearFolderCache(userId, accountId);
    return { deletedFilesCount, folderFound: true };
};

module.exports = {
    ROOT_FOLDER_NAME,
    clearFolderCache,
    ensureKnowledgeHubFolders,
    ensureKnowledgeHubFoldersWithAuth,
    listFolderFiles,
    verifyFileInKnowledgeHub,
    uploadFileToFolder,
    getDriveFileContent,
    deleteDriveFile,
    deleteKnowledgeHubFolderWithAuth,
    moveFileToFolder
};
