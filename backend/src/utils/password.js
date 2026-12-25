const crypto = require("crypto");
const { promisify } = require("util");

const scryptAsync = promisify(crypto.scrypt);

const SALT_BYTES = 16;
const KEY_LENGTH = 64;
const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1 };

/**
 * Hashes a plain-text password using scrypt with a random per-password salt.
 * Returns a "<saltHex>:<hashHex>" string.
 */
const hashPassword = async (password) => {
    if (typeof password !== "string" || password.length === 0) {
        throw new Error("Password must be a non-empty string");
    }

    const salt = crypto.randomBytes(SALT_BYTES).toString("hex");
    const derivedKey = await scryptAsync(password, salt, KEY_LENGTH, SCRYPT_OPTIONS);

    return `${salt}:${derivedKey.toString("hex")}`;
};

/**
 * Verifies a plain-text password against a stored "<saltHex>:<hashHex>" hash
 * using constant-time comparison.
 */
const verifyPassword = async (password, storedHash) => {
    if (typeof password !== "string" || typeof storedHash !== "string") {
        return false;
    }

    const parts = storedHash.split(":");
    if (parts.length !== 2) {
        return false;
    }

    const [salt, keyHex] = parts;
    if (!salt || !keyHex || !/^[0-9a-fA-F]+$/.test(keyHex)) {
        return false;
    }

    const expectedKey = Buffer.from(keyHex, "hex");
    const derivedKey = await scryptAsync(password, salt, expectedKey.length, SCRYPT_OPTIONS);

    if (derivedKey.length !== expectedKey.length) {
        return false;
    }

    return crypto.timingSafeEqual(derivedKey, expectedKey);
};

module.exports = {
    hashPassword,
    verifyPassword
};
