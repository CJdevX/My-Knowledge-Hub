const crypto = require("crypto");

const ALGORITHM = "aes-256-gcm";

const getKey = () => {
    const key = process.env.TOKEN_ENCRYPTION_KEY;

    if (!key || !/^[0-9a-fA-F]{64}$/.test(key)) {
        throw new Error(
            "TOKEN_ENCRYPTION_KEY must be a 64-character hexadecimal key"
        );
    }

    return Buffer.from(key, "hex");
};

const encryptTokens = (tokens) => {
    const iv = crypto.randomBytes(12);

    const cipher = crypto.createCipheriv(
        ALGORITHM,
        getKey(),
        iv
    );

    let encrypted = cipher.update(
        JSON.stringify(tokens),
        "utf8",
        "hex"
    );

    encrypted += cipher.final("hex");

    const authTag = cipher.getAuthTag();

    return [
        iv.toString("hex"),
        authTag.toString("hex"),
        encrypted
    ].join(":");
};

const decryptTokens = (encryptedData) => {
    if (typeof encryptedData !== "string") {
        throw new Error("Invalid encrypted token format");
    }

    const parts = encryptedData.split(":");
    if (parts.length !== 3) {
        throw new Error("Invalid encrypted token format");
    }

    const [ivHex, authTagHex, encrypted] = parts;
    const isHex = (value) => /^[0-9a-fA-F]+$/.test(value);

    if (
        ivHex.length !== 24 ||
        authTagHex.length !== 32 ||
        encrypted.length === 0 ||
        !isHex(ivHex) ||
        !isHex(authTagHex) ||
        !isHex(encrypted)
    ) {
        throw new Error("Invalid encrypted token format");
    }

    const decipher = crypto.createDecipheriv(
        ALGORITHM,
        getKey(),
        Buffer.from(ivHex, "hex")
    );

    decipher.setAuthTag(Buffer.from(authTagHex, "hex"));

    let decrypted = decipher.update(
        encrypted,
        "hex",
        "utf8"
    );

    decrypted += decipher.final("utf8");

    return JSON.parse(decrypted);
};

module.exports = {
    encryptTokens,
    decryptTokens
};