import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../hooks/useAuth";
import { useRouter } from "../hooks/useRouter";
import { useToast } from "../hooks/useToast";
import { getBackendUrl } from "../services/apiClient";
import {
  disconnectGoogleAccount,
  getGoogleAccounts,
  setPrimaryGoogleAccount,
} from "../services/googleService";

const parseOauthNotice = (search) => {
  if (!search) {
    return null;
  }

  const params = new URLSearchParams(search);
  const googleStatus = params.get("google");

  if (googleStatus === "connected") {
    const email = params.get("email");
    return {
      type: "success",
      message: email
        ? `Google Drive connected (${email}).`
        : "Google Drive account connected successfully.",
    };
  }

  if (googleStatus === "error") {
    return {
      type: "error",
      message: params.get("message") || "Google account connection failed.",
    };
  }

  return null;
};

export function SettingsPage() {
  const { user, refreshUser } = useAuth();
  const { search, navigate } = useRouter();
  const { addToast } = useToast();

  const [accounts, setAccounts] = useState([]);
  const [loadingAccounts, setLoadingAccounts] = useState(true);
  const [accountsError, setAccountsError] = useState("");
  const [oauthNotice] = useState(() => parseOauthNotice(search));
  const [disconnectingId, setDisconnectingId] = useState(null);
  const [promotingId, setPromotingId] = useState(null);
  const [pendingDisconnect, setPendingDisconnect] = useState(null);
  const [confirmPermanentDelete, setConfirmPermanentDelete] = useState(false);

  const loadAccounts = useCallback(async () => {
    setLoadingAccounts(true);
    setAccountsError("");

    try {
      const response = await getGoogleAccounts();
      setAccounts(response?.accounts || []);
    } catch (error) {
      setAccountsError(error.message || "Failed to load connected Google accounts");
    } finally {
      setLoadingAccounts(false);
    }
  }, []);

  useEffect(() => {
    let active = true;

    getGoogleAccounts()
      .then((response) => {
        if (active) {
          setAccounts(response?.accounts || []);
          setAccountsError("");
        }
      })
      .catch((error) => {
        if (active) {
          setAccountsError(error.message || "Failed to load connected Google accounts");
        }
      })
      .finally(() => {
        if (active) {
          setLoadingAccounts(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const notice = parseOauthNotice(search);
    if (!notice) {
      return;
    }

    addToast(notice.message, notice.type);
    navigate("/settings", { replace: true });
  }, [addToast, navigate, search]);

  const handleSetPrimary = async (account) => {
    setPromotingId(account._id);
    setAccountsError("");

    try {
      await setPrimaryGoogleAccount(account._id);
      await loadAccounts();
      await refreshUser();
      addToast(`${account.email} set as primary storage account`, "success");
    } catch (error) {
      setAccountsError(error.message || "Failed to update primary Google account");
    } finally {
      setPromotingId(null);
    }
  };

  const handleStartDisconnect = (account) => {
    setPendingDisconnect(account);
    setConfirmPermanentDelete(false);
    setAccountsError("");
  };

  const handleCancelDisconnect = () => {
    setPendingDisconnect(null);
    setConfirmPermanentDelete(false);
  };

  const handleConfirmDisconnect = async (deleteFiles) => {
    if (!pendingDisconnect) return;

    const account = pendingDisconnect;
    setDisconnectingId(account._id);
    setAccountsError("");

    try {
      const res = await disconnectGoogleAccount(account._id, { deleteFiles });
      setAccounts((prev) => prev.filter((item) => item._id !== account._id));
      await refreshUser();
      setPendingDisconnect(null);
      setConfirmPermanentDelete(false);
      addToast(
        res?.message ||
          (deleteFiles
            ? `Disconnected ${account.email} and deleted KnowledgeHub files`
            : `Disconnected ${account.email} (files kept in Google Drive)`),
        "success"
      );
    } catch (error) {
      setAccountsError(
        error.message ||
          "Failed to disconnect Google account. Credentials were kept so you can retry."
      );
    } finally {
      setDisconnectingId(null);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Settings</h1>
          <p className="page-subtitle">
            Manage your account and connected Google Drive / Google Docs storage.
          </p>
        </div>
      </div>

      <div style={{ display: "grid", gap: "16px", maxWidth: "720px" }}>
        <section className="card">
          <h2 className="section-title" style={{ marginBottom: "10px" }}>
            Account Profile
          </h2>
          <div style={{ display: "grid", gap: "6px", fontSize: "14px", color: "var(--text-secondary)" }}>
            <div>
              <strong style={{ color: "var(--text-primary)" }}>Name:</strong>{" "}
              {user?.name || "—"}
            </div>
            <div>
              <strong style={{ color: "var(--text-primary)" }}>Email:</strong>{" "}
              {user?.email || "—"}
            </div>
          </div>
        </section>

        <section className="card">
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "12px",
              marginBottom: "8px",
              flexWrap: "wrap",
            }}
          >
            <h2 className="section-title">Google Integration</h2>
            {!loadingAccounts && (
              <span
                className={`status-badge ${
                  accounts.some((acc) => acc.isActive)
                    ? "status-archived"
                    : "status-pending"
                }`}
              >
                {accounts.some((acc) => acc.isActive)
                  ? `${accounts.length} Connected`
                  : "Not Connected"}
              </span>
            )}
          </div>

          <p style={{ margin: "0 0 14px", fontSize: "14px", color: "var(--text-secondary)" }}>
            Authorize My Knowledge Hub to create Google Docs for archived posts and store attachments in Google Drive.
          </p>

          {oauthNotice && (
            <div
              className={`alert ${
                oauthNotice.type === "success" ? "alert-success" : "alert-error"
              }`}
              role="status"
            >
              {oauthNotice.message}
            </div>
          )}

          {accountsError && (
            <div className="alert alert-error" role="alert">
              {accountsError}{" "}
              <button
                type="button"
                className="link-btn"
                onClick={loadAccounts}
              >
                Retry
              </button>
            </div>
          )}

          {loadingAccounts ? (
            <p style={{ margin: "0 0 14px", fontSize: "14px", color: "var(--text-muted)" }}>
              Checking connected Google accounts...
            </p>
          ) : accounts.length === 0 ? (
            <div className="alert alert-info" style={{ marginBottom: "14px" }}>
              No Google Drive account is connected yet. Connect one to enable archiving to Google Docs.
            </div>
          ) : (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "10px",
                marginBottom: "16px",
              }}
            >
              {accounts.map((account, index) => (
                <div
                  key={account._id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "12px",
                    padding: "12px 14px",
                    borderRadius: "var(--radius-sm)",
                    border: "1px solid var(--border-color)",
                    background: "var(--bg-subtle)",
                    flexWrap: "wrap",
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "8px",
                        flexWrap: "wrap",
                      }}
                    >
                      <strong style={{ fontSize: "14px", color: "var(--text-primary)" }}>
                        {account.email}
                      </strong>
                      <span
                        className={`status-badge ${
                          account.isActive ? "status-archived" : "status-failed"
                        }`}
                      >
                        {account.isActive ? "Active" : "Inactive"}
                      </span>
                      {index === 0 && (
                        <span className="status-badge status-pending">
                          Primary
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: "12px", color: "var(--text-muted)", marginTop: "2px" }}>
                      Google Drive &amp; Google Docs
                    </div>
                  </div>

                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                    {index !== 0 && (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={promotingId === account._id || disconnectingId === account._id}
                        onClick={() => handleSetPrimary(account)}
                      >
                        {promotingId === account._id ? "Updating..." : "Set Primary"}
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={disconnectingId === account._id || promotingId === account._id}
                      onClick={() => handleStartDisconnect(account)}
                    >
                      {disconnectingId === account._id ? "Removing..." : "Remove Google Drive"}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {pendingDisconnect && (
            <div
              className="card"
              style={{
                marginBottom: "16px",
                borderColor: confirmPermanentDelete ? "#fca5a5" : "var(--border-strong)",
                background: confirmPermanentDelete ? "#fef2f2" : "var(--bg-subtle)",
              }}
            >
              {!confirmPermanentDelete ? (
                <>
                  <h3 style={{ margin: "0 0 6px", fontSize: "15px" }}>
                    Remove Google Drive ({pendingDisconnect.email})
                  </h3>
                  <p style={{ margin: "0 0 12px", fontSize: "13px", color: "var(--text-secondary)" }}>
                    Do you want to keep the files you previously saved using Knowledge Hub?
                  </p>
                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={disconnectingId === pendingDisconnect._id}
                      onClick={() => handleConfirmDisconnect(false)}
                    >
                      {disconnectingId === pendingDisconnect._id
                        ? "Disconnecting..."
                        : "YES — Keep My Files"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ color: "var(--danger)", borderColor: "#fca5a5" }}
                      disabled={disconnectingId === pendingDisconnect._id}
                      onClick={() => setConfirmPermanentDelete(true)}
                    >
                      NO — Delete My Files
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={disconnectingId === pendingDisconnect._id}
                      onClick={handleCancelDisconnect}
                    >
                      Cancel
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <h3 style={{ margin: "0 0 6px", fontSize: "15px", color: "var(--danger)" }}>
                    Confirm Permanent Deletion
                  </h3>
                  <p style={{ margin: "0 0 12px", fontSize: "13px", color: "var(--text-secondary)" }}>
                    Are you sure you want to permanently delete all files previously saved by Knowledge Hub from your Google Drive? This action cannot be easily undone.
                  </p>
                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ background: "var(--danger)" }}
                      disabled={disconnectingId === pendingDisconnect._id}
                      onClick={() => handleConfirmDisconnect(true)}
                    >
                      {disconnectingId === pendingDisconnect._id
                        ? "Deleting & Disconnecting..."
                        : "Permanently Delete"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={disconnectingId === pendingDisconnect._id}
                      onClick={handleCancelDisconnect}
                    >
                      Cancel
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          <a
            href={getBackendUrl("/api/google/connect")}
            className="btn btn-primary"
          >
            {accounts.length > 0
              ? "Connect Another Google Account"
              : "Connect Google Account"}
          </a>
        </section>
      </div>
    </div>
  );
}
