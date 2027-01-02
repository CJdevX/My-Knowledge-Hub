const normalizeSourceUrl = (url) => {
    if (url === undefined || url === null) {
        return { valid: true, value: null };
    }

    if (typeof url !== "string") {
        return { valid: false, value: null };
    }

    const trimmed = url.trim();
    if (!trimmed) {
        return { valid: true, value: null };
    }

    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
            return { valid: false, value: null };
        }
        return { valid: true, value: parsed.toString() };
    } catch {
        return { valid: false, value: null };
    }
};

const isSafeId = (value) =>
    typeof value === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(value.trim());

module.exports = {
    normalizeSourceUrl,
    isSafeId
};
