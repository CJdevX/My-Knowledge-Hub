const formatUser = (user) => ({
    id: user._id,
    name: user.name,
    email: user.email,
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt
});

// Return currently active personal user
const getMe = (req, res) => {
    return res.status(200).json({
        success: true,
        data: {
            user: formatUser(req.user)
        }
    });
};

module.exports = {
    getMe
};
