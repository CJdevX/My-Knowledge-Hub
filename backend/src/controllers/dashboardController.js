const Post = require("../models/Post");

const getDashboardStats = async (req, res) => {
    try {
        const userId = req.user._id;

        const [
            totalPosts,
            archivedToDocsCount,
            pendingOrFailedCount,
            softArchivedCount,
            tagAgg,
            categoryAgg,
            platformAgg
        ] = await Promise.all([
            Post.countDocuments({ userId }),
            Post.countDocuments({ userId, status: "archived" }),
            Post.countDocuments({ userId, status: { $in: ["pending", "failed"] } }),
            Post.countDocuments({ userId, isArchived: true }),
            Post.aggregate([
                { $match: { userId } },
                { $unwind: "$tags" },
                { $group: { _id: "$tags", count: { $sum: 1 } } },
                { $sort: { count: -1, _id: 1 } }
            ]),
            Post.aggregate([
                { $match: { userId } },
                { $group: { _id: "$category", count: { $sum: 1 } } },
                { $sort: { count: -1, _id: 1 } }
            ]),
            Post.aggregate([
                { $match: { userId } },
                { $group: { _id: "$source.platform", count: { $sum: 1 } } },
                { $sort: { count: -1 } }
            ])
        ]);

        return res.status(200).json({
            success: true,
            data: {
                totalPosts,
                archivedToDocsCount,
                pendingOrFailedCount,
                softArchivedCount,
                uniqueTagsCount: tagAgg.length,
                topTags: tagAgg.slice(0, 10).map((item) => ({
                    tag: item._id,
                    count: item.count
                })),
                categories: categoryAgg.map((item) => ({
                    category: item._id || "Uncategorized",
                    count: item.count
                })),
                platforms: platformAgg.map((item) => ({
                    platform: item._id || "other",
                    count: item.count
                }))
            }
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: "Failed to load dashboard statistics",
            error: error.message
        });
    }
};

const getDashboardRecent = async (req, res) => {
    try {
        const userId = req.user._id;
        const limit = Math.min(20, Math.max(1, parseInt(req.query.limit, 10) || 5));

        const [recentSaved, recentlyAccessed] = await Promise.all([
            Post.find({ userId, isArchived: { $ne: true } })
                .select("-images.dataUrl")
                .sort({ createdAt: -1 })
                .limit(limit),
            Post.find({ userId, lastAccessedAt: { $ne: null } })
                .select("-images.dataUrl")
                .sort({ lastAccessedAt: -1 })
                .limit(limit)
        ]);

        return res.status(200).json({
            success: true,
            data: {
                recentSaved,
                recentlyAccessed
            }
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: "Failed to load recent dashboard items",
            error: error.message
        });
    }
};

module.exports = {
    getDashboardStats,
    getDashboardRecent
};
