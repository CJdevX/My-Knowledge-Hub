const mongoose = require("mongoose");
const Post = require("../models/Post");
const StorageAccount = require("../models/StorageAccount");

const DEFAULT_OWNER_ID = new mongoose.Types.ObjectId("000000000000000000000001");

const resolvePersonalOwnerId = async () => {
    const existingAccount = await StorageAccount.findOne({ isActive: true })
        .sort({ priority: 1, createdAt: 1 })
        .select("userId");
    if (existingAccount?.userId) {
        return existingAccount.userId;
    }

    const existingPost = await Post.findOne()
        .sort({ createdAt: 1 })
        .select("userId");
    if (existingPost?.userId) {
        return existingPost.userId;
    }

    return DEFAULT_OWNER_ID;
};

/**
 * Automatically authenticates the personal owner for single-user mode.
 */
const requireAuth = async (req, res, next) => {
    try {
        let ownerId = null;

        if (req.session?.userId && mongoose.isValidObjectId(req.session.userId)) {
            ownerId = new mongoose.Types.ObjectId(req.session.userId);
        } else {
            ownerId = await resolvePersonalOwnerId();
            if (req.session) {
                req.session.userId = ownerId.toString();
            }
        }

        req.user = {
            _id: ownerId,
            name: "Personal Owner",
            email: "personal@knowledgehub.local",
            isActive: true
        };

        return next();
    } catch (error) {
        return next(error);
    }
};

module.exports = {
    requireAuth
};
