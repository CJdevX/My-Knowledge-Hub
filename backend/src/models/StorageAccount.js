
const mongoose = require("mongoose");

const storageAccountSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true
        },

        provider: {
            type: String,
            enum: ["google_drive"],
            default: "google_drive"
        },

        accountName: {
            type: String,
            required: true,
            trim: true
        },

        email: {
            type: String,
            required: true,
            trim: true,
            lowercase: true
        },

        rootFolderId: {
            type: String,
            default: null
        },

        isActive: {
            type: Boolean,
            default: true
        },

        priority: {
            type: Number,
            default: 1,
            min: 1
        },

        encryptedTokens: {
            type: String,
            required: true,
            select: false
        }

    },

    {
        timestamps: true
    }
);

storageAccountSchema.index({ userId: 1, priority: 1, isActive: 1 });
storageAccountSchema.index({ userId: 1, email: 1, provider: 1 }, { unique: true });

module.exports = mongoose.model(
    "StorageAccount",
    storageAccountSchema
);