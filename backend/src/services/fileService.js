const { fetchImageAsset } = require("./urlPreviewService");
const {
    uploadFileToFolder,
    getDriveFileContent,
    deleteDriveFile
} = require("./googleDriveService");

const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024; // 20 MB

const ALLOWED_IMAGE_TYPES = new Set([
    "image/jpeg",
    "image/jpg",
    "image/png",
    "image/gif",
    "image/webp",
    "image/avif"
]);

const ALLOWED_ATTACHMENT_TYPES = new Set([
    "application/pdf",
    "text/plain",
    "text/csv",
    "application/json",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/zip",
    ...ALLOWED_IMAGE_TYPES
]);

const DATA_URL_REGEX = /^data:([a-zA-Z0-9.+/-]+);base64,([A-Za-z0-9+/=]+)$/;

const parseBase64DataUrl = (dataUrl) => {
    if (typeof dataUrl !== "string") return null;
    const match = dataUrl.trim().match(DATA_URL_REGEX);
    if (!match) return null;

    const mimeType = match[1].toLowerCase();
    const buffer = Buffer.from(match[2], "base64");
    if (!buffer.length) return null;

    return { mimeType, buffer };
};

const validateUploadPayload = ({ mimeType, bufferLength, targetFolder }) => {
    if (targetFolder === "images") {
        if (!ALLOWED_IMAGE_TYPES.has(mimeType)) {
            throw new Error(`Unsupported image type: ${mimeType}`);
        }
        if (bufferLength > MAX_IMAGE_BYTES) {
            throw new Error("Image exceeds the 10 MB size limit");
        }
        return;
    }

    if (!ALLOWED_ATTACHMENT_TYPES.has(mimeType)) {
        throw new Error(`Unsupported attachment type: ${mimeType}`);
    }
    if (bufferLength > MAX_ATTACHMENT_BYTES) {
        throw new Error("Attachment exceeds the 20 MB size limit");
    }
};

const uploadPostAsset = async ({
    dataUrl = "",
    url = "",
    fileName = "",
    mimeType = "",
    targetFolder = "images",
    postId = "",
    userId,
    accountId = null
}) => {
    let buffer = null;
    let resolvedMime = (mimeType || "").toLowerCase();
    let resolvedName = (fileName || "").trim();

    if (dataUrl) {
        const parsed = parseBase64DataUrl(dataUrl);
        if (!parsed) {
            throw new Error("Invalid base64 data URL");
        }
        buffer = parsed.buffer;
        resolvedMime = parsed.mimeType;
    } else if (url) {
        const asset = await fetchImageAsset(url);
        buffer = asset.buffer;
        resolvedMime = asset.mimeType;
        resolvedName = resolvedName || asset.fileName;
    } else {
        throw new Error("Either dataUrl or url is required to upload a file");
    }

    validateUploadPayload({
        mimeType: resolvedMime,
        bufferLength: buffer.length,
        targetFolder
    });

    const ext = resolvedMime.split("/")[1]?.replace("jpeg", "jpg") || "bin";
    const finalName = resolvedName || `${targetFolder === "images" ? "image" : "attachment"}.${ext}`;

    return uploadFileToFolder({
        buffer,
        fileName: finalName,
        mimeType: resolvedMime,
        targetFolder,
        appProperties: postId ? { postId: String(postId) } : {},
        userId,
        accountId
    });
};

const getOwnedFile = ({ fileId, userId, accountId = null }) =>
    getDriveFileContent({ fileId, userId, accountId });

const deleteOwnedFile = ({ fileId, userId, accountId = null }) =>
    deleteDriveFile({ fileId, userId, accountId });

module.exports = {
    ALLOWED_IMAGE_TYPES,
    ALLOWED_ATTACHMENT_TYPES,
    parseBase64DataUrl,
    uploadPostAsset,
    getOwnedFile,
    deleteOwnedFile
};
