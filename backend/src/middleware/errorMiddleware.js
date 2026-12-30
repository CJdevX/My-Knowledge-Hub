const notFoundHandler = (req, res) => {
    res.status(404).json({
        success: false,
        message: "Route not found"
    });
};

const errorHandler = (err, req, res, _next) => {
    console.error("Unhandled Server Error:", err.message);

    if (err?.type === "entity.too.large") {
        return res.status(413).json({
            success: false,
            message: "Request payload is too large"
        });
    }

    if (err?.name === "SyntaxError" && err?.status === 400 && "body" in err) {
        return res.status(400).json({
            success: false,
            message: "Invalid JSON request body"
        });
    }

    return res.status(err.status || 500).json({
        success: false,
        message: err.message || "Internal server error"
    });
};

module.exports = {
    notFoundHandler,
    errorHandler
};
