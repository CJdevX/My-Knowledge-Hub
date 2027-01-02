const DEFAULT_OWNER_ID = "personal_owner";

/**
 * Identifies the authenticated application user.
 * Uses a single-user personal owner ID by default while isolating session userIds for future multi-user support.
 */
const requireAuth = (req, res, next) => {
    try {
        if (!req.session?.userId) {
            if (req.session) {
                req.session.userId = DEFAULT_OWNER_ID;
            }
        }

        const userId = req.session?.userId || DEFAULT_OWNER_ID;

        req.user = {
            _id: userId,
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
