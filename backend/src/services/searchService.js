const { searchPostsByTags: searchIndexByTags } = require("./indexService");
const { formatPostForApi } = require("./postService");
const { normalizeTags } = require("../utils/normalizeTags");

/**
 * Tag-only search against knowledgehub.json in Google Drive appDataFolder.
 * Default match mode for multiple tags is "OR" (pass "AND" to require all tags).
 */
const searchByTags = async ({
    userId,
    accountId = null,
    tags,
    mode = "OR",
    sourceType = "",
    favorite = false,
    sort = "newest"
}) => {
    const normalized = normalizeTags(tags);
    if (normalized.length === 0) {
        const err = new Error("Please provide at least one valid tag to search");
        err.status = 400;
        throw err;
    }

    const normalizedMode = String(mode || "OR").toUpperCase() === "AND" ? "AND" : "OR";

    let matches = await searchIndexByTags({
        userId,
        accountId,
        tags: normalized,
        matchMode: normalizedMode
    });

    if (sourceType) {
        const platform = String(sourceType).trim().toLowerCase();
        matches = matches.filter((m) => m.sourceType === platform);
    }

    if (favorite) {
        matches = matches.filter((m) => Boolean(m.isFavorite));
    }

    matches.sort((a, b) => {
        const diff = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        return sort === "oldest" ? -diff : diff;
    });

    return {
        tags: normalized,
        mode: normalizedMode,
        results: matches.map(formatPostForApi)
    };
};

module.exports = {
    searchByTags
};
