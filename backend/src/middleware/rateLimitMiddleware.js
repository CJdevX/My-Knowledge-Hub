const createRateLimiter = ({
    windowMs = 15 * 60 * 1000,
    max = 60,
    message = "Too many requests. Please try again later."
} = {}) => {
    const hits = new Map();

    return (req, res, next) => {
        const now = Date.now();
        const key = `${req.ip || "local"}:${req.baseUrl || ""}`;
        const entry = hits.get(key);

        if (!entry || now > entry.resetAt) {
            hits.set(key, { count: 1, resetAt: now + windowMs });
            return next();
        }

        if (entry.count >= max) {
            const retryAfterSeconds = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
            res.set("Retry-After", String(retryAfterSeconds));
            return res.status(429).json({
                success: false,
                message
            });
        }

        entry.count += 1;
        return next();
    };
};

module.exports = {
    createRateLimiter
};
