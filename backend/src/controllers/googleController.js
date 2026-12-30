const crypto = require("crypto");
const mongoose = require("mongoose");
const { google } = require("googleapis");

const StorageAccount = require("../models/StorageAccount");

const {
    createOAuth2Client,
    SCOPES,
    REQUIRED_STORAGE_SCOPES
} = require("../config/googleOAuth");

const {
    encryptTokens,
    decryptTokens
} = require("../services/tokenEncryption");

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
        state: state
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

        // Exchange authorization code for tokens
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
                    message: "Missing required Google Drive or Google Docs permissions. Please allow all requested permissions."
                })
            );
        }

        oauth2Client.setCredentials(tokens);

        // Get Google account email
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

        // Find existing account
        const existingAccount = await StorageAccount
            .findOne({
                userId,
                email: email.toLowerCase(),
                provider: "google_drive"
            })
            .select("+encryptedTokens");

        // Preserve only the previous refresh_token if Google did not return a new one
        let previousTokens = {};

        if (existingAccount?.encryptedTokens) {
            previousTokens = decryptTokens(
                existingAccount.encryptedTokens
            );
        }

        const combinedTokens = {
            ...(previousTokens.refresh_token ? { refresh_token: previousTokens.refresh_token } : {}),
            ...tokens
        };

        const encryptedTokens = encryptTokens(combinedTokens);

        const priority = existingAccount
            ? existingAccount.priority
            : (await StorageAccount.countDocuments({ userId })) + 1;

        // Save or update account
        await StorageAccount.findOneAndUpdate(
            {
                userId,
                email: email.toLowerCase(),
                provider: "google_drive"
            },
            {
                $set: {
                    accountName: email,
                    email: email.toLowerCase(),
                    encryptedTokens: encryptedTokens,
                    isActive: true
                },
                $setOnInsert: {
                    userId,
                    provider: "google_drive",
                    priority: priority
                }
            },
            {
                upsert: true,
                returnDocument: "after",
                runValidators: true
            }
        );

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
        const accounts = await StorageAccount
            .find({
                userId: req.user._id,
                provider: "google_drive"
            })
            .sort({ priority: 1, createdAt: 1 })
            .select("_id provider accountName email isActive priority createdAt updatedAt");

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

// 4. Disconnect a Google storage account for the current user
const disconnectGoogleAccount = async (req, res) => {
    try {
        const { id } = req.params;

        if (!mongoose.isValidObjectId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid storage account ID"
            });
        }

        const deleted = await StorageAccount.findOneAndDelete({
            _id: id,
            userId: req.user._id,
            provider: "google_drive"
        });

        if (!deleted) {
            return res.status(404).json({
                success: false,
                message: "Google account not found"
            });
        }

        return res.status(200).json({
            success: true,
            message: "Google account disconnected",
            accountId: id
        });
    } catch (error) {
        console.error("Disconnect Google Account Error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Failed to disconnect Google account"
        });
    }
};

// 5. Set a Google storage account as primary for the current user
const setPrimaryGoogleAccount = async (req, res) => {
    try {
        const { id } = req.params;

        if (!mongoose.isValidObjectId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid storage account ID"
            });
        }

        const target = await StorageAccount.findOne({
            _id: id,
            userId: req.user._id,
            provider: "google_drive"
        });

        if (!target) {
            return res.status(404).json({
                success: false,
                message: "Google account not found"
            });
        }

        const otherAccounts = await StorageAccount
            .find({
                userId: req.user._id,
                provider: "google_drive",
                _id: { $ne: target._id }
            })
            .sort({ priority: 1, createdAt: 1 });

        target.priority = 1;
        target.isActive = true;
        await target.save();

        await Promise.all(
            otherAccounts.map((acc, index) => {
                acc.priority = index + 2;
                return acc.save();
            })
        );

        return res.status(200).json({
            success: true,
            message: `${target.email} is now the primary Google account`,
            accountId: target._id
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
        const accounts = await StorageAccount
            .find({
                userId: req.user._id,
                provider: "google_drive"
            })
            .sort({ priority: 1, createdAt: 1 })
            .select("_id provider accountName email isActive priority createdAt updatedAt");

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

// 7. Spec-aligned disconnect endpoint (disconnects specified accountId or primary account)
const disconnectGoogle = async (req, res) => {
    try {
        const accountId = req.body?.accountId || null;

        if (accountId && !mongoose.isValidObjectId(accountId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid storage account ID"
            });
        }

        const target = accountId
            ? await StorageAccount.findOneAndDelete({
                _id: accountId,
                userId: req.user._id,
                provider: "google_drive"
            })
            : await StorageAccount.findOneAndDelete(
                {
                    userId: req.user._id,
                    provider: "google_drive"
                },
                { sort: { priority: 1, createdAt: 1 } }
            );

        if (!target) {
            return res.status(404).json({
                success: false,
                message: "No connected Google account found"
            });
        }

        return res.status(200).json({
            success: true,
            message: "Google account disconnected",
            accountId: target._id
        });
    } catch (error) {
        console.error("Disconnect Google Error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Failed to disconnect Google account"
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