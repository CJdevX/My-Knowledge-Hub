const { google } = require("googleapis");

const StorageAccount = require("../models/StorageAccount");

const {
    decryptTokens,
    encryptTokens
} = require("./tokenEncryption");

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

    // Get the connected Google account for this user
    const query = accountId
        ? { _id: accountId, userId, isActive: true }
        : { userId, isActive: true };

    const account = await StorageAccount
        .findOne(query)
        .sort({ priority: 1 })
        .select("+encryptedTokens");

    if (!account) {
        throw new Error("No active Google account found");
    }

    if (!account.encryptedTokens) {
        throw new Error("Google account tokens not found");
    }

    // Decrypt stored tokens
    const tokens = decryptTokens(account.encryptedTokens);

    if (!tokens.refresh_token) {
        throw new Error(
            "Google refresh token missing. Please reconnect the account."
        );
    }

    // Create a dedicated OAuth client
    const oauth2Client = new google.auth.OAuth2(
        process.env.GOOGLE_CLIENT_ID,
        process.env.GOOGLE_CLIENT_SECRET,
        process.env.GOOGLE_REDIRECT_URI
    );

    oauth2Client.setCredentials(tokens);

    // Save refreshed tokens securely
    oauth2Client.on("tokens", async (newTokens) => {
        try {
            const updatedTokens = {
                ...tokens,
                ...newTokens
            };

            await StorageAccount.findByIdAndUpdate(
                account._id,
                {
                    $set: {
                        encryptedTokens: encryptTokens(updatedTokens)
                    }
                }
            );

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

module.exports = {
    createGoogleClient,
    formatGoogleAuthError
};