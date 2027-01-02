const crypto = require("crypto");
const { google } = require("googleapis");

const {
    createOAuth2Client,
    SCOPES,
    REQUIRED_STORAGE_SCOPES
} = require("../config/googleOAuth");
const {
    listAccounts,
    upsertAccount,
    setPrimaryAccount,
    removeAccount
} = require("../services/tokenStoreService");
const {
    createGoogleClient,
    formatGoogleAuthError,
    revokeGoogleTokens
} = require("../services/googleAuthService");
const { deleteKnowledgeHubFolderWithAuth } = require("../services/googleDriveService");
const { deleteAllAppDataFilesWithAuth } = require("../services/indexService");
const { isSafeId } = require("../utils/validators");

const getFrontendSettingsUrl = (params = {}) => {
    const baseUrl = (process.env.FRONTEND_URL || "http://localhost:5173").replace(/\/$/, "");
    const query = new URLSearchParams(params).toString();
    return query ? `${baseUrl}/settings?${query}` : `${baseUrl}/settings`;
};

// 1. Start Google OAuth
const connectGoogle = (req, res) => {
    const state = crypto
        .randomBytes(32)
        .toString("hex");

    req.session.googleOAuthState = state;
    req.session.googleOAuthUserId = req.user._id.toString();

    const oauth2Client = createOAuth2Client();
    const authUrl = oauth2Client.generateAuthUrl({
        access_type: "offline",
        prompt: "consent",
        scope: SCOPES,
        state
    });

    return res.redirect(authUrl);
};

// 2. Google OAuth Callback
const googleCallback = async (req, res) => {
    try {
        const { code, state, error } = req.query;
        const userId = req.user._id;

        if (error) {
            return res.redirect(
                getFrontendSettingsUrl({
                    google: "error",
                    message: "Google authorization was not completed."
                })
            );
        }

        if (
            !state ||
            !req.session.googleOAuthState ||
            state !== req.session.googleOAuthState ||
            req.session.googleOAuthUserId !== userId.toString()
        ) {
            return res.redirect(
                getFrontendSettingsUrl({
                    google: "error",
                    message: "Invalid OAuth state. Please try again."
                })
            );
        }

        delete req.session.googleOAuthState;
        delete req.session.googleOAuthUserId;

        if (!code) {
            return res.redirect(
                getFrontendSettingsUrl({
                    google: "error",
                    message: "Authorization code is missing."
                })
            );
        }

        const oauth2Client = createOAuth2Client();
        const { tokens } = await oauth2Client.getToken(code);

        const grantedScopes = typeof tokens.scope === "string"
            ? tokens.scope.split(/\s+/).filter(Boolean)
            : [];
        const hasRequiredScopes = REQUIRED_STORAGE_SCOPES.every((scope) =>
            grantedScopes.includes(scope)
        );

        if (grantedScopes.length > 0 && !hasRequiredScopes) {
            return res.redirect(
                getFrontendSettingsUrl({
                    google: "error",
                    message: "Missing required Google Drive, AppData, or Docs permissions. Please allow all requested permissions."
                })
            );
        }

        oauth2Client.setCredentials(tokens);

        const oauth2 = google.oauth2({
            auth: oauth2Client,
            version: "v2"
        });

        const { data: userInfo } = await oauth2.userinfo.get();
        const email = userInfo.email;

        if (!email) {
            return res.redirect(
                getFrontendSettingsUrl({
                    google: "error",
                    message: "Unable to retrieve Google account email."
                })
            );
        }

        await upsertAccount({
            userId,
            email,
            accountName: userInfo.name || email,
            tokens
        });

        return res.redirect(
            getFrontendSettingsUrl({
                google: "connected",
                email
            })
        );
    } catch (error) {
        console.error("Google OAuth Error:", error.message);

        return res.redirect(
            getFrontendSettingsUrl({
                google: "error",
                message: "Google account connection failed. Check the backend logs."
            })
        );
    }
};

// 3. List connected Google storage accounts for the current user
const getConnectedAccounts = async (req, res) => {
    try {
        const accounts = await listAccounts(req.user._id);

        return res.status(200).json({
            success: true,
            count: accounts.length,
            accounts
        });
    } catch (error) {
        console.error("Get Connected Accounts Error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Failed to load connected Google accounts"
        });
    }
};

const performSafeDisconnect = async ({ userId, accountId = null, deleteFiles = false }) => {
    let cleanupSummary = null;

    if (deleteFiles) {
        const { auth, account } = await createGoogleClient({ userId, accountId });
        const appDataDeleted = await deleteAllAppDataFilesWithAuth({ auth });
        const driveCleanup = await deleteKnowledgeHubFolderWithAuth({
            auth,
            userId,
            accountId: account._id
        });
        cleanupSummary = {
            appDataFilesDeleted: appDataDeleted,
            driveFilesDeleted: driveCleanup.deletedFilesCount
        };
    }

    const removed = await removeAccount({
        userId,
        accountId
    });

    if (!removed) {
        return null;
    }

    if (removed.tokens) {
        await revokeGoogleTokens(removed.tokens).catch((revokeError) => {
            console.warn("Google token revocation skipped:", revokeError.message);
        });
    }

    return {
        removed,
        cleanupSummary
    };
};

// 4. Disconnect a Google storage account for the current user
const disconnectGoogleAccount = async (req, res) => {
    try {
        const { id } = req.params;
        const deleteFiles =
            req.body?.deleteFiles === true || req.query?.deleteFiles === "true";

        if (!isSafeId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid storage account ID"
            });
        }

        const result = await performSafeDisconnect({
            userId: req.user._id,
            accountId: id,
            deleteFiles
        });

        if (!result) {
            return res.status(404).json({
                success: false,
                message: "Google account not found"
            });
        }

        return res.status(200).json({
            success: true,
            message: deleteFiles
                ? "Google account disconnected and KnowledgeHub files permanently deleted"
                : "Google account disconnected (your KnowledgeHub files were kept)",
            accountId: id,
            deleteFiles,
            ...(result.cleanupSummary ? { cleanup: result.cleanupSummary } : {})
        });
    } catch (error) {
        console.error("Disconnect Google Account Error:", error.message);
        return res.status(500).json({
            success: false,
            message: formatGoogleAuthError(error) || "Failed to disconnect Google account"
        });
    }
};

// 5. Set a Google storage account as primary for the current user
const setPrimaryGoogleAccount = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isSafeId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid storage account ID"
            });
        }

        const updated = await setPrimaryAccount({
            userId: req.user._id,
            accountId: id
        });

        if (!updated) {
            return res.status(404).json({
                success: false,
                message: "Google account not found"
            });
        }

        return res.status(200).json({
            success: true,
            message: `${updated.email} is now the primary Google account`,
            accountId: updated._id
        });
    } catch (error) {
        console.error("Set Primary Google Account Error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Failed to update primary Google account"
        });
    }
};

// 6. Spec-aligned Google connection status endpoint
const getGoogleStatus = async (req, res) => {
    try {
        const accounts = await listAccounts(req.user._id);
        const activeAccounts = accounts.filter((acc) => acc.isActive);

        return res.status(200).json({
            success: true,
            connected: activeAccounts.length > 0,
            count: accounts.length,
            primaryAccount: activeAccounts[0] || null,
            accounts
        });
    } catch (error) {
        console.error("Get Google Status Error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Failed to load Google connection status"
        });
    }
};

// 7. Spec-aligned disconnect endpoint (supports Keep My Files / Delete My Files)
const disconnectGoogle = async (req, res) => {
    try {
        const accountId = req.body?.accountId || null;
        const deleteFiles =
            req.body?.deleteFiles === true || req.query?.deleteFiles === "true";

        if (accountId && !isSafeId(accountId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid storage account ID"
            });
        }

        const result = await performSafeDisconnect({
            userId: req.user._id,
            accountId,
            deleteFiles
        });

        if (!result) {
            return res.status(404).json({
                success: false,
                message: "No connected Google account found"
            });
        }

        return res.status(200).json({
            success: true,
            message: deleteFiles
                ? "Google account disconnected and KnowledgeHub files permanently deleted"
                : "Google account disconnected (your KnowledgeHub files were kept)",
            accountId: result.removed.account._id,
            deleteFiles,
            ...(result.cleanupSummary ? { cleanup: result.cleanupSummary } : {})
        });
    } catch (error) {
        console.error("Disconnect Google Error:", error.message);
        return res.status(500).json({
            success: false,
            message: formatGoogleAuthError(error) || "Failed to disconnect Google account"
        });
    }
};

module.exports = {
    connectGoogle,
    googleCallback,
    getConnectedAccounts,
    getGoogleStatus,
    disconnectGoogle,
    disconnectGoogleAccount,
    setPrimaryGoogleAccount
};
