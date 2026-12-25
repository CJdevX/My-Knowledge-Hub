const User = require("../models/User");
const { hashPassword, verifyPassword } = require("../utils/password");

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;

const formatUser = (user) => ({
    id: user._id,
    name: user.name,
    email: user.email,
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt
});

const establishSession = (req, userId) => new Promise((resolve, reject) => {
    req.session.regenerate((err) => {
        if (err) {
            return reject(err);
        }

        req.session.userId = userId.toString();
        return resolve();
    });
});

// Register a new user
const register = async (req, res, next) => {
    try {
        const { name, email, password } = req.body;

        if (typeof name !== "string" || name.trim().length < 2) {
            return res.status(400).json({
                success: false,
                message: "Name must be at least 2 characters"
            });
        }

        if (typeof email !== "string" || !EMAIL_REGEX.test(email.trim())) {
            return res.status(400).json({
                success: false,
                message: "Valid email is required"
            });
        }

        if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
            return res.status(400).json({
                success: false,
                message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters`
            });
        }

        const normalizedEmail = email.trim().toLowerCase();
        const existingUser = await User.findOne({ email: normalizedEmail });

        if (existingUser) {
            return res.status(409).json({
                success: false,
                message: "An account with this email already exists"
            });
        }

        const passwordHash = await hashPassword(password);

        const user = await User.create({
            name: name.trim(),
            email: normalizedEmail,
            passwordHash
        });

        await establishSession(req, user._id);

        return res.status(201).json({
            success: true,
            message: "Account registered successfully",
            data: {
                user: formatUser(user)
            }
        });
    } catch (error) {
        if (error?.code === 11000) {
            return res.status(409).json({
                success: false,
                message: "An account with this email already exists"
            });
        }

        if (error?.name === "ValidationError") {
            return res.status(400).json({
                success: false,
                message: error.message
            });
        }

        return next(error);
    }
};

// Log in an existing user
const login = async (req, res, next) => {
    try {
        const { email, password } = req.body;

        if (typeof email !== "string" || typeof password !== "string" || !email.trim() || !password) {
            return res.status(400).json({
                success: false,
                message: "Email and password are required"
            });
        }

        const normalizedEmail = email.trim().toLowerCase();
        const user = await User.findOne({ email: normalizedEmail }).select("+passwordHash");

        if (!user) {
            return res.status(401).json({
                success: false,
                message: "Invalid email or password"
            });
        }

        const isValidPassword = await verifyPassword(password, user.passwordHash);
        if (!isValidPassword) {
            return res.status(401).json({
                success: false,
                message: "Invalid email or password"
            });
        }

        if (!user.isActive) {
            return res.status(403).json({
                success: false,
                message: "This account has been deactivated"
            });
        }

        user.lastLoginAt = new Date();
        await user.save();

        await establishSession(req, user._id);

        return res.status(200).json({
            success: true,
            message: "Logged in successfully",
            data: {
                user: formatUser(user)
            }
        });
    } catch (error) {
        return next(error);
    }
};

// Log out current user
const logout = (req, res, next) => {
    if (!req.session) {
        return res.status(200).json({
            success: true,
            message: "Logged out successfully"
        });
    }

    req.session.destroy((err) => {
        if (err) {
            return next(err);
        }

        res.clearCookie("connect.sid");
        return res.status(200).json({
            success: true,
            message: "Logged out successfully"
        });
    });
};

// Return currently authenticated user
const getMe = (req, res) => {
    return res.status(200).json({
        success: true,
        data: {
            user: formatUser(req.user)
        }
    });
};

module.exports = {
    register,
    login,
    logout,
    getMe
};
