const { readIndex } = require("../services/indexService");
const { formatPostForApi } = require("../services/postService");

const getDashboardStats = async (req, res) => {
    try {
        let posts = [];
        try {
            const indexData = await readIndex({ userId: req.user._id });
            posts = indexData.posts || [];
        } catch {
            // Return empty stats when Google Drive is not connected yet
            posts = [];
        }

        const tagCounts = new Map();
        const platformCounts = new Map();

        for (const post of posts) {
            const platform = post.sourceType || "other";
            platformCounts.set(platform, (platformCounts.get(platform) || 0) + 1);
            for (const tag of post.tags || []) {
                tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1);
            }
        }

        const topTags = [...tagCounts.entries()]
            .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
            .slice(0, 10)
            .map(([tag, count]) => ({ tag, count }));

        const platforms = [...platformCounts.entries()]
            .sort((a, b) => b[1] - a[1])
            .map(([platform, count]) => ({ platform, count }));

        return res.status(200).json({
            success: true,
            data: {
                totalPosts: posts.length,
                archivedToDocsCount: posts.filter((p) => Boolean(p.googleDocId)).length,
                pendingOrFailedCount: posts.filter((p) => !p.googleDocId).length,
                uniqueTagsCount: tagCounts.size,
                topTags,
                platforms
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
        const limit = Math.min(20, Math.max(1, parseInt(req.query.limit, 10) || 5));
        let posts = [];
        try {
            const indexData = await readIndex({ userId: req.user._id });
            posts = indexData.posts || [];
        } catch {
            posts = [];
        }

        const recentSaved = [...posts]
            .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
            .slice(0, limit)
            .map(formatPostForApi);

        return res.status(200).json({
            success: true,
            data: {
                recentSaved,
                recentlyAccessed: []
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
