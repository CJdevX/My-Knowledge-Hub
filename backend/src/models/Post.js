
const mongoose = require("mongoose");

const postSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            required: true,
            index: true
        },

        title: {
            type: String,
            required: true,
            trim: true
        },

        content: {
            type: String,
            trim: true,
            default: ""
        },

        category: {
            type: String,
            trim: true,
            default: "Uncategorized"
        },

        tags: {
            type: [String],
            default: []
        },

        source: {
            platform: {
                type: String,
                enum: ["facebook", "telegram", "website", "other"],
                default: "other"
            },

            url: {
                type: String,
                trim: true,
                default: null
            }
        },

        storage: {
            provider: {
                type: String,
                enum: ["google_drive"],
                default: "google_drive"
            },

            accountId: {
                type: mongoose.Schema.Types.ObjectId,
                ref: "StorageAccount",
                default: null
            },

            driveId: {
                type: String,
                default: null
            },

            documentId: {
                type: String,
                default: null
            },

            documentUrl: {
                type: String,
                default: null
            }
        },

        status: {
            type: String,
            enum: ["pending", "processing", "archived", "failed"],
            default: "pending"
        },

        isArchived: {
            type: Boolean,
            default: false,
            index: true
        },

        lastAccessedAt: {
            type: Date,
            default: null
        },

        isFavorite: {
            type: Boolean,
            default: false
        },

        images: {
            type: [
                {
                    markerId: {
                        type: String,
                        trim: true,
                        default: ""
                    },
                    url: {
                        type: String,
                        trim: true,
                        default: ""
                    },
                    dataUrl: {
                        type: String,
                        default: ""
                    },
                    driveFileId: {
                        type: String,
                        default: null
                    },
                    mimeType: {
                        type: String,
                        trim: true,
                        default: ""
                    },
                    fileName: {
                        type: String,
                        trim: true,
                        default: ""
                    }
                }
            ],
            default: []
        },

        attachments: {
            type: [
                {
                    fileName: {
                        type: String,
                        trim: true,
                        default: "Attachment"
                    },
                    mimeType: {
                        type: String,
                        trim: true,
                        default: ""
                    },
                    driveFileId: {
                        type: String,
                        default: null
                    },
                    sourceUrl: {
                        type: String,
                        trim: true,
                        default: ""
                    }
                }
            ],
            default: []
        }
    },

    {
        timestamps: true
    }
);

postSchema.index({ userId: 1, tags: 1 });
postSchema.index({ userId: 1, category: 1 });
postSchema.index({ userId: 1, "source.platform": 1 });
postSchema.index({ userId: 1, createdAt: -1 });
postSchema.index(
    { userId: 1, "source.url": 1 },
    {
        unique: true,
        partialFilterExpression: {
            "source.url": { $type: "string" }
        }
    }
);

module.exports = mongoose.model("Post", postSchema);