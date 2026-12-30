const express = require("express");
const cors = require("cors");
const session = require("express-session");
require("dotenv").config();

const connectDB = require("./config/db");
const Post = require("./models/Post");
const StorageAccount = require("./models/StorageAccount");
const authRoutes = require("./routes/authRoutes");
const postRoutes = require("./routes/postRoutes");
const googleRoutes = require("./routes/googleRoutes");
const dashboardRoutes = require("./routes/dashboardRoutes");
const { notFoundHandler, errorHandler } = require("./middleware/errorMiddleware");
const { createRateLimiter } = require("./middleware/rateLimitMiddleware");

const validateEnv = () => {
    const requiredVars = [
        "MONGODB_URI",
        "SESSION_SECRET",
        "TOKEN_ENCRYPTION_KEY",
        "GOOGLE_CLIENT_ID",
        "GOOGLE_CLIENT_SECRET",
        "GOOGLE_REDIRECT_URI"
    ];

    const missing = requiredVars.filter((name) => !process.env[name] || !process.env[name].trim());
    if (missing.length > 0) {
        throw new Error(`Missing required environment variables: ${missing.join(", ")}`);
    }

    if (!/^[0-9a-fA-F]{64}$/.test(process.env.TOKEN_ENCRYPTION_KEY.trim())) {
        throw new Error("TOKEN_ENCRYPTION_KEY must be a 64-character hexadecimal string");
    }
};

validateEnv();

const app = express();

if (process.env.NODE_ENV === "production") {
    app.set("trust proxy", 1);
}

app.use(cors({
    origin: process.env.FRONTEND_URL || "http://localhost:5173",
    credentials: true
}));
app.use(express.json({ limit: "15mb" }));
app.use(session({
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax"
    }
}));

const sensitiveLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 120,
    message: "Too many requests to this endpoint. Please try again shortly."
});

app.use("/api/v1/auth", authRoutes);
app.use("/api/google", sensitiveLimiter, googleRoutes);
app.use("/api/v1/posts", postRoutes);
app.use("/api/posts", postRoutes);
app.use("/api/v1/dashboard", dashboardRoutes);
app.use("/api/dashboard", dashboardRoutes);

app.get("/", (req, res) => {
    res.json({
        success: true,
        message: "My Knowledge Hub API is running."
    });
});

app.use(notFoundHandler);
app.use(errorHandler);

const startServer = async () => {
    await connectDB();

    try {
        await Promise.all([
            Post.syncIndexes(),
            StorageAccount.syncIndexes()
        ]);
    } catch (error) {
        console.error("Failed to sync database indexes:", error.message);
    }

    const PORT = process.env.PORT || 5000;
    app.listen(PORT, () => {
        console.log(`Server is running on port ${PORT}.`);
    });
};

startServer();
