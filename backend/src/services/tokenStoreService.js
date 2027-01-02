const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { encryptTokens, decryptTokens } = require("./tokenEncryption");

const STORAGE_DIR = path.resolve(__dirname, "../../storage");
const TOKEN_STORE_PATH = path.join(STORAGE_DIR, "encrypted-tokens.json");

let writeQueue = Promise.resolve();

const ensureStorageDir = async () => {
    await fs.promises.mkdir(STORAGE_DIR, { recursive: true });
};

const readStore = async () => {
    await ensureStorageDir();

    try {
        const raw = await fs.promises.readFile(TOKEN_STORE_PATH, "utf8");
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            return {
                schemaVersion: 1,
                users: parsed.users && typeof parsed.users === "object" ? parsed.users : {}
            };
        }
    } catch (error) {
        if (error.code !== "ENOENT") {
            console.warn("Token store read warning, reinitializing empty store:", error.message);
        }
    }

    return {
        schemaVersion: 1,
        users: {}
    };
};

const writeStore = async (store) => {
    await ensureStorageDir();
    const tempPath = `${TOKEN_STORE_PATH}.${crypto.randomBytes(6).toString("hex")}.tmp`;
    await fs.promises.writeFile(tempPath, JSON.stringify(store, null, 2), "utf8");
    await fs.promises.rename(tempPath, TOKEN_STORE_PATH);
};

const withStoreLock = (fn) => {
    const run = writeQueue.then(() => fn());
    writeQueue = run.catch(() => {});
    return run;
};

const toPublicAccount = (record) => ({
    _id: record._id,
    provider: record.provider || "google_drive",
    accountName: record.accountName || record.email,
    email: record.email,
    isActive: record.isActive !== false,
    priority: record.priority || 1,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt
});

const listAccounts = async (userId) => {
    const key = String(userId);
    const store = await readStore();
    const records = Array.isArray(store.users[key]) ? store.users[key] : [];
    return [...records]
        .sort((a, b) => (a.priority || 1) - (b.priority || 1))
        .map(toPublicAccount);
};

const getAccountWithTokens = async ({ userId, accountId = null }) => {
    const key = String(userId);
    const store = await readStore();
    const records = (Array.isArray(store.users[key]) ? store.users[key] : [])
        .filter((acc) => acc.isActive !== false)
        .sort((a, b) => (a.priority || 1) - (b.priority || 1));

    const target = accountId
        ? records.find((acc) => acc._id === String(accountId))
        : records[0];

    if (!target || !target.encryptedTokens) {
        return null;
    }

    return {
        ...target,
        tokens: decryptTokens(target.encryptedTokens)
    };
};

const upsertAccount = ({ userId, email, accountName, tokens }) =>
    withStoreLock(async () => {
        const key = String(userId);
        const normalizedEmail = String(email || "").trim().toLowerCase();
        const store = await readStore();
        const records = Array.isArray(store.users[key]) ? [...store.users[key]] : [];
        const now = new Date().toISOString();

        const existingIndex = records.findIndex(
            (acc) => acc.email === normalizedEmail && (acc.provider || "google_drive") === "google_drive"
        );

        let previousTokens = {};
        if (existingIndex !== -1 && records[existingIndex].encryptedTokens) {
            try {
                previousTokens = decryptTokens(records[existingIndex].encryptedTokens);
            } catch {
                previousTokens = {};
            }
        }

        const combinedTokens = {
            ...(previousTokens.refresh_token ? { refresh_token: previousTokens.refresh_token } : {}),
            ...tokens
        };

        const encryptedTokens = encryptTokens(combinedTokens);

        if (existingIndex !== -1) {
            records[existingIndex] = {
                ...records[existingIndex],
                accountName: accountName || normalizedEmail,
                email: normalizedEmail,
                encryptedTokens,
                isActive: true,
                updatedAt: now
            };
        } else {
            records.push({
                _id: crypto.randomBytes(12).toString("hex"),
                provider: "google_drive",
                accountName: accountName || normalizedEmail,
                email: normalizedEmail,
                encryptedTokens,
                isActive: true,
                priority: records.length + 1,
                createdAt: now,
                updatedAt: now
            });
        }

        store.users[key] = records;
        await writeStore(store);

        const saved = existingIndex !== -1 ? records[existingIndex] : records[records.length - 1];
        return toPublicAccount(saved);
    });

const updateAccountTokens = ({ userId, accountId, tokens }) =>
    withStoreLock(async () => {
        const key = String(userId);
        const store = await readStore();
        const records = Array.isArray(store.users[key]) ? [...store.users[key]] : [];
        const idx = records.findIndex((acc) => acc._id === String(accountId));
        if (idx === -1) return null;

        records[idx] = {
            ...records[idx],
            encryptedTokens: encryptTokens(tokens),
            updatedAt: new Date().toISOString()
        };
        store.users[key] = records;
        await writeStore(store);
        return toPublicAccount(records[idx]);
    });

const setPrimaryAccount = ({ userId, accountId }) =>
    withStoreLock(async () => {
        const key = String(userId);
        const store = await readStore();
        const records = Array.isArray(store.users[key]) ? [...store.users[key]] : [];
        const target = records.find((acc) => acc._id === String(accountId));
        if (!target) return null;

        const others = records
            .filter((acc) => acc._id !== String(accountId))
            .sort((a, b) => (a.priority || 1) - (b.priority || 1));

        target.priority = 1;
        target.isActive = true;
        target.updatedAt = new Date().toISOString();

        others.forEach((acc, index) => {
            acc.priority = index + 2;
        });

        store.users[key] = [target, ...others];
        await writeStore(store);
        return toPublicAccount(target);
    });

const removeAccount = ({ userId, accountId = null }) =>
    withStoreLock(async () => {
        const key = String(userId);
        const store = await readStore();
        const records = Array.isArray(store.users[key]) ? [...store.users[key]] : [];
        if (records.length === 0) return null;

        const sorted = [...records].sort((a, b) => (a.priority || 1) - (b.priority || 1));
        const target = accountId
            ? sorted.find((acc) => acc._id === String(accountId))
            : sorted[0];

        if (!target) return null;

        let decrypted = null;
        if (target.encryptedTokens) {
            try {
                decrypted = decryptTokens(target.encryptedTokens);
            } catch {
                decrypted = null;
            }
        }

        const remaining = sorted
            .filter((acc) => acc._id !== target._id)
            .map((acc, index) => ({ ...acc, priority: index + 1 }));

        if (remaining.length > 0) {
            store.users[key] = remaining;
        } else {
            delete store.users[key];
        }

        await writeStore(store);
        return {
            account: toPublicAccount(target),
            tokens: decrypted
        };
    });

module.exports = {
    TOKEN_STORE_PATH,
    listAccounts,
    getAccountWithTokens,
    upsertAccount,
    updateAccountTokens,
    setPrimaryAccount,
    removeAccount
};
