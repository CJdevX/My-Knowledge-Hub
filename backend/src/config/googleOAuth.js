const { google } = require("googleapis");

const createOAuth2Client = () => new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    process.env.GOOGLE_REDIRECT_URI
);

const REQUIRED_STORAGE_SCOPES = [
    "https://www.googleapis.com/auth/drive.file",
    "https://www.googleapis.com/auth/drive.appdata",
    "https://www.googleapis.com/auth/documents"
];

const SCOPES = [
    "openid",
    "https://www.googleapis.com/auth/userinfo.email",
    "https://www.googleapis.com/auth/userinfo.profile",
    ...REQUIRED_STORAGE_SCOPES
];

module.exports = {
    createOAuth2Client,
    SCOPES,
    REQUIRED_STORAGE_SCOPES
};
