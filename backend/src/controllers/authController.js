const { listAccounts } = require("../services/tokenStoreService");

// Return currently active user with primary connected Google account name
const getMe = async (req, res) => {
    try {
        const accounts = await listAccounts(req.user._id);
        const primaryAccount = accounts.find((acc) => acc.isActive) || accounts[0] || null;

        return res.status(200).json({
            success: true,
            data: {
                user: {
                    id: req.user._id,
                    name: primaryAccount
                        ? primaryAccount.accountName || primaryAccount.email
                        : "Not Connected",
                    email: primaryAccount ? primaryAccount.email : "",
                    googleConnected: Boolean(primaryAccount)
                }
            }
        });
    } catch {
        return res.status(200).json({
            success: true,
            data: {
                user: {
                    id: req.user._id,
                    name: "Not Connected",
                    email: "",
                    googleConnected: false
                }
            }
        });
    }
};

module.exports = {
    getMe
};
