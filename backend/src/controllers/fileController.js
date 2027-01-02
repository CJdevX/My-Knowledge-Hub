const {
    uploadPostAsset,
    getOwnedFile,
    deleteOwnedFile
} = require("../services/fileService");
const { formatGoogleAuthError } = require("../services/googleAuthService");
const { isSafeId } = require("../utils/validators");

const uploadFile = async (req, res) => {
    try {
        const {
            dataUrl = "",
            url = "",
            fileName = "",
            mimeType = "",
            targetFolder = "attachments",
            postId = ""
        } = req.body || {};

        if (targetFolder !== "images" && targetFolder !== "attachments") {
            return res.status(400).json({
                success: false,
                message: "targetFolder must be 'images' or 'attachments'"
            });
        }

        const uploaded = await uploadPostAsset({
            dataUrl,
            url,
            fileName,
            mimeType,
            targetFolder,
            postId,
            userId: req.user._id
        });

        return res.status(201).json({
            success: true,
            message: "File uploaded to Google Drive",
            data: uploaded
        });
    } catch (error) {
        const status = /Unsupported|exceeds|required|Invalid/i.test(error.message) ? 400 : 500;
        return res.status(status).json({
            success: false,
            message: formatGoogleAuthError(error) || "File upload failed"
        });
    }
};

const getFile = async (req, res) => {
    try {
        const { fileId } = req.params;
        if (!isSafeId(fileId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid file ID"
            });
        }

        const file = await getOwnedFile({
            fileId,
            userId: req.user._id
        });

        res.set("Content-Type", file.mimeType);
        res.set("Content-Disposition", `inline; filename="${encodeURIComponent(file.fileName || "file")}"`);
        res.set("Cache-Control", "private, max-age=3600");
        return res.send(file.buffer);
    } catch (error) {
        const status = /Access denied/i.test(error.message)
            ? 403
            : /not found/i.test(error.message)
                ? 404
                : 500;
        return res.status(status).json({
            success: false,
            message: formatGoogleAuthError(error) || "Failed to retrieve file"
        });
    }
};

const removeFile = async (req, res) => {
    try {
        const { fileId } = req.params;
        if (!isSafeId(fileId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid file ID"
            });
        }

        const deleted = await deleteOwnedFile({
            fileId,
            userId: req.user._id
        });

        if (!deleted) {
            return res.status(404).json({
                success: false,
                message: "File not found in KnowledgeHub"
            });
        }

        return res.status(200).json({
            success: true,
            message: "File deleted from Google Drive",
            fileId
        });
    } catch (error) {
        const status = /Access denied/i.test(error.message) ? 403 : 500;
        return res.status(status).json({
            success: false,
            message: formatGoogleAuthError(error) || "Failed to delete file"
        });
    }
};

module.exports = {
    uploadFile,
    getFile,
    removeFile
};
