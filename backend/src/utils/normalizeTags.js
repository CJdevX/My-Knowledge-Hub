const normalizeTag = (rawTag) => {
    if (typeof rawTag !== "string") {
        return "";
    }

    return rawTag
        .trim()
        .toLowerCase()
        .replace(/^#+/, "");
};

const normalizeTags = (tags) => {
    if (typeof tags === "string") {
        tags = tags.split(",");
    }

    if (!Array.isArray(tags)) {
        return [];
    }

    return [...new Set(tags.map(normalizeTag).filter((tag) => tag.length > 0))];
};

module.exports = {
    normalizeTag,
    normalizeTags
};
