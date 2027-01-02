const { searchByTags } = require("../services/searchService");
const { formatGoogleAuthError } = require("../services/googleAuthService");

const handleSearch = async (req, res) => {
    try {
        const rawTags = req.method === "POST"
            ? (req.body?.tags ?? req.body?.tag)
            : (req.query?.tag ?? req.query?.tags);

        const mode = req.method === "POST" ? req.body?.mode : req.query?.mode;
        const sourceType = req.method === "POST"
            ? (req.body?.sourceType || req.body?.platform || "")
            : (req.query?.sourceType || req.query?.platform || "");
        const favorite = req.method === "POST"
            ? Boolean(req.body?.favorite)
            : req.query?.favorite === "true";
        const sort = (req.method === "POST" ? req.body?.sort : req.query?.sort) === "oldest"
            ? "oldest"
            : "newest";

        const result = await searchByTags({
            userId: req.user._id,
            tags: rawTags,
            mode,
            sourceType,
            favorite,
            sort
        });

        return res.status(200).json({
            success: true,
            tags: result.tags,
            mode: result.mode,
            count: result.results.length,
            data: result.results
        });
    } catch (error) {
        const status = error?.status || 500;
        return res.status(status).json({
            success: false,
            message: formatGoogleAuthError(error) || "Failed to search posts"
        });
    }
};

module.exports = {
    handleSearch
};
