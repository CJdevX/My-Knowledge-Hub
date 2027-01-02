const express = require("express");
const cors = require("cors");
const session = require("express-session");
require("dotenv").config();

const authRoutes = require("./routes/authRoutes");
const postRoutes = require("./routes/postRoutes");
const googleRoutes = require("./routes/googleRoutes");
const dashboardRoutes = require("./routes/dashboardRoutes");
const fileRoutes = require("./routes/fileRoutes");
const searchRoutes = require("./routes/searchRoutes");
const { validateEnv } = require("./config/env");
const { notFoundHandler, errorHandler } = require("./middleware/errorMiddleware");
const { createRateLimiter } = require("./middleware/rateLimitMiddleware");

const env = validateEnv();

const app = express();

if (env.nodeEnv === "production") {
    app.set("trust proxy", 1);
}

app.use(cors({
    origin: env.frontendUrl,
    credentials: true
}));
app.use(express.json({ limit: "25mb" }));
app.use(session({
    secret: env.sessionSecret,
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        secure: env.nodeEnv === "production",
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
app.use("/api/files", fileRoutes);
app.use("/api/search", searchRoutes);
app.use("/api/v1/dashboard", dashboardRoutes);
app.use("/api/dashboard", dashboardRoutes);

app.get("/", (req, res) => {
    res.json({
        success: true,
        message: "My Knowledge Hub API is running (Google Drive + appDataFolder storage)."
    });
});

app.use(notFoundHandler);
app.use(errorHandler);

app.listen(env.port, () => {
    console.log(`Server is running on port ${env.port}.`);
});
