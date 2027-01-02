const validateEnv = () => {
    const requiredVars = [
        "SESSION_SECRET",
        "TOKEN_ENCRYPTION_KEY",
        "GOOGLE_CLIENT_ID",
        "GOOGLE_CLIENT_SECRET",
        "GOOGLE_REDIRECT_URI"
    ];

    const missing = requiredVars.filter(
        (name) => !process.env[name] || !process.env[name].trim()
    );

    if (missing.length > 0) {
        throw new Error(`Missing required environment variables: ${missing.join(", ")}`);
    }

    if (!/^[0-9a-fA-F]{64}$/.test(process.env.TOKEN_ENCRYPTION_KEY.trim())) {
        throw new Error("TOKEN_ENCRYPTION_KEY must be a 64-character hexadecimal string");
    }

    return {
        port: Number(process.env.PORT) || 5000,
        nodeEnv: process.env.NODE_ENV || "development",
        frontendUrl: process.env.FRONTEND_URL || "http://localhost:5173",
        googleClientId: process.env.GOOGLE_CLIENT_ID.trim(),
        googleClientSecret: process.env.GOOGLE_CLIENT_SECRET.trim(),
        googleRedirectUri: process.env.GOOGLE_REDIRECT_URI.trim(),
        tokenEncryptionKey: process.env.TOKEN_ENCRYPTION_KEY.trim(),
        sessionSecret: process.env.SESSION_SECRET.trim()
    };
};

module.exports = {
    validateEnv
};
