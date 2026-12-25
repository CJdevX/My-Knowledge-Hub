const express = require("express");
const cors = require("cors");
const session = require("express-session");
require("dotenv").config();

const connectDB = require("./config/db");
const StorageAccount = require("./models/StorageAccount");
const authRoutes = require("./routes/authRoutes");
const postRoutes = require("./routes/postRoutes");
const googleRoutes = require("./routes/googleRoutes");

const app = express();

if (process.env.NODE_ENV === "production") {
    app.set("trust proxy", 1);
}

if (!process.env.SESSION_SECRET) {
    throw new Error("SESSION_SECRET environment variable is required");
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

app.use("/api/v1/auth", authRoutes);
app.use("/api/google", googleRoutes);
app.use("/api/v1/posts", postRoutes);

app.get("/", (req, res) => {
    res.json({
        success: true,
        message: "My Knowledge Hub API is running."
    });
});

app.use((req, res) => {
    res.status(404).json({
        success: false,
        message: "Route not found"
    });
});

app.use((err, req, res, _next) => {
    console.error("Unhandled Server Error:", err.message);
    res.status(err.status || 500).json({
        success: false,
        message: err.message || "Internal server error"
    });
});

const startServer = async () => {
    await connectDB();

    try {
        await StorageAccount.syncIndexes();
    } catch (error) {
        console.error("Failed to sync StorageAccount indexes:", error.message);
    }

    const PORT = process.env.PORT || 5000;
    app.listen(PORT, () => {
        console.log(`Server is running on port ${PORT}.`);
    });
};

startServer();