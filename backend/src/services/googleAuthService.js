const { google } = require("googleapis");
const {
    getAccountWithTokens,
    updateAccountTokens
} = require("./tokenStoreService");

const formatGoogleAuthError = (error) => {
    const rawMessage = error?.response?.data?.error_description || error?.response?.data?.error || error?.message || "";
    if (/invalid_grant/i.test(rawMessage)) {
        return "Google authorization expired or was revoked. Please disconnect and reconnect your Google account in Settings.";
    }
    if (/insufficient authentication scopes|insufficient permission/i.test(rawMessage)) {
        return "Google account is missing Drive/Docs permissions. Please reconnect in Settings and allow all permissions.";
    }
    return rawMessage || "Google authentication failed";
};

const createGoogleClient = async ({ userId, accountId = null } = {}) => {
    if (!userId) {
        throw new Error("User ID is required to access Google storage account");
    }

    const account = await getAccountWithTokens({ userId, accountId });

    if (!account) {
        throw new Error("No active Google account found");
    }

    const tokens = account.tokens;
    if (!tokens?.refresh_token) {
        throw new Error(
            "Google refresh token missing. Please reconnect the account."
        );
    }

    const oauth2Client = new google.auth.OAuth2(
        process.env.GOOGLE_CLIENT_ID,
        process.env.GOOGLE_CLIENT_SECRET,
        process.env.GOOGLE_REDIRECT_URI
    );

    oauth2Client.setCredentials(tokens);

    oauth2Client.on("tokens", async (newTokens) => {
        try {
            const updatedTokens = {
                ...tokens,
                ...newTokens
            };
            await updateAccountTokens({
                userId,
                accountId: account._id,
                tokens: updatedTokens
            });
            console.log("Google OAuth tokens updated securely");
        } catch (error) {
            console.error(
                "Failed to save refreshed Google tokens:",
                error.message
            );
        }
    });

    return {
        auth: oauth2Client,
        account
    };
};

const revokeGoogleTokens = async (tokens) => {
    const tokenToRevoke = tokens?.refresh_token || tokens?.access_token;
    if (!tokenToRevoke) {
        return false;
    }

    const oauth2Client = new google.auth.OAuth2(
        process.env.GOOGLE_CLIENT_ID,
        process.env.GOOGLE_CLIENT_SECRET,
        process.env.GOOGLE_REDIRECT_URI
    );

    await oauth2Client.revokeToken(tokenToRevoke);
    return true;
};

module.exports = {
    createGoogleClient,
    formatGoogleAuthError,
    revokeGoogleTokens
};
