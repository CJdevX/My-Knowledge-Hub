import { useCallback, useEffect, useState } from "react";
import { EmptyState } from "../components/EmptyState";
import { LoadingSpinner } from "../components/LoadingSpinner";
import { PostCard } from "../components/PostCard";
import { StatCard } from "../components/StatCard";
import { TagChip } from "../components/TagChip";
import { useRouter } from "../hooks/useRouter";
import { getGoogleAccounts } from "../services/googleService";
import { getDashboardRecent, getDashboardStats } from "../services/postService";

export function DashboardPage() {
  const { navigate } = useRouter();
  const [stats, setStats] = useState(null);
  const [recentSaved, setRecentSaved] = useState([]);
  const [recentlyAccessed, setRecentlyAccessed] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [googleAccounts, setGoogleAccounts] = useState([]);
  const [loadingStorage, setLoadingStorage] = useState(true);
  const [reloadToken, setReloadToken] = useState(0);

  const refetch = useCallback(() => {
    setReloadToken((prev) => prev + 1);
  }, []);

  useEffect(() => {
    let active = true;

    Promise.resolve()
      .then(() => {
        if (active) {
          setLoading(true);
          setError("");
        }
        return Promise.all([getDashboardStats(), getDashboardRecent(5)]);
      })
      .then(([statsRes, recentRes]) => {
        if (!active) return;
        setStats(statsRes?.data || null);
        setRecentSaved(recentRes?.data?.recentSaved || []);
        setRecentlyAccessed(recentRes?.data?.recentlyAccessed || []);
      })
      .catch((err) => {
        if (active) {
          setError(err.message || "Failed to load dashboard");
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [reloadToken]);

  useEffect(() => {
    let active = true;

    getGoogleAccounts()
      .then((res) => {
        if (active) {
          setGoogleAccounts(res?.accounts || []);
        }
      })
      .catch(() => {
        if (active) {
          setGoogleAccounts([]);
        }
      })
      .finally(() => {
        if (active) {
          setLoadingStorage(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Dashboard</h1>
          <p className="page-subtitle">
            Overview of your archived knowledge, categories, tags, and storage status.
          </p>
        </div>

        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => navigate("/library")}
          >
            Browse Library
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => navigate("/capture")}
          >
            + New Capture
          </button>
        </div>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          {error}{" "}
          <button type="button" className="link-btn" onClick={refetch}>
            Retry
          </button>
        </div>
      )}

      <div className="stats-grid">
        <StatCard
          label="Total Saved Posts"
          value={loading ? "—" : (stats?.totalPosts ?? 0)}
          hint="Indexed in MongoDB"
        />
        <StatCard
          label="Archived to Docs"
          value={loading ? "—" : (stats?.archivedToDocsCount ?? 0)}
          hint="Backed up in Google Docs"
        />
        <StatCard
          label="Pending / Attention"
          value={loading ? "—" : (stats?.pendingOrFailedCount ?? 0)}
          hint="Awaiting or failed archive"
        />
        <StatCard
          label="Unique Tags"
          value={loading ? "—" : (stats?.uniqueTagsCount ?? 0)}
          hint="Across your library"
        />
      </div>

      {loading ? (
        <LoadingSpinner label="Loading dashboard..." />
      ) : (
        <div className="dashboard-grid">
          <div style={{ display: "grid", gap: "18px" }}>
            <section className="card">
              <div className="section-header">
                <h2 className="section-title">Recent Saved Items</h2>
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => navigate("/library")}
                >
                  View all
                </button>
              </div>

              {recentSaved.length === 0 ? (
                <EmptyState
                  title="No saved posts yet"
                  description="Start by capturing a post URL and saving it to your library."
                  action={
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => navigate("/capture")}
                    >
                      Capture First Post
                    </button>
                  }
                />
              ) : (
                <div className="post-list">
                  {recentSaved.map((post) => (
                    <PostCard
                      key={post._id}
                      post={post}
                      onOpenPost={(item) => navigate(`/posts/${item._id}`)}
                      onTagClick={(tag) =>
                        navigate(`/library?tag=${encodeURIComponent(tag)}`)
                      }
                    />
                  ))}
                </div>
              )}
            </section>

            {recentlyAccessed.length > 0 && (
              <section className="card">
                <div className="section-header">
                  <h2 className="section-title">Recently Accessed</h2>
                </div>
                <div className="post-list">
                  {recentlyAccessed.map((post) => (
                    <PostCard
                      key={`accessed-${post._id}`}
                      post={post}
                      onOpenPost={(item) => navigate(`/posts/${item._id}`)}
                      onTagClick={(tag) =>
                        navigate(`/library?tag=${encodeURIComponent(tag)}`)
                      }
                    />
                  ))}
                </div>
              </section>
            )}
          </div>

          <aside style={{ display: "grid", gap: "18px" }}>
            <section className="card">
              <div className="section-header">
                <h2 className="section-title">Top Tags</h2>
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => navigate("/tags")}
                >
                  Manage
                </button>
              </div>

              {!stats?.topTags?.length ? (
                <p style={{ margin: 0, fontSize: "14px", color: "var(--text-secondary)" }}>
                  Tags will appear here as you archive posts.
                </p>
              ) : (
                <div className="tag-list">
                  {stats.topTags.map(({ tag, count }) => (
                    <TagChip
                      key={tag}
                      label={tag}
                      count={count}
                      onClick={() =>
                        navigate(`/library?tag=${encodeURIComponent(tag)}`)
                      }
                    />
                  ))}
                </div>
              )}

              <hr style={{ border: "none", borderTop: "1px solid var(--border-color)", margin: "18px 0" }} />

              <h3 style={{ margin: "0 0 10px", fontSize: "14px" }}>Categories</h3>
              {!stats?.categories?.length ? (
                <p style={{ margin: 0, fontSize: "13px", color: "var(--text-secondary)" }}>
                  No categories yet.
                </p>
              ) : (
                <div style={{ display: "grid", gap: "6px" }}>
                  {stats.categories.slice(0, 8).map(({ category, count }) => (
                    <button
                      key={category}
                      type="button"
                      className="link-btn"
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        fontSize: "13px",
                        fontWeight: 500,
                        color: "var(--text-primary)",
                      }}
                      onClick={() =>
                        navigate(`/library?category=${encodeURIComponent(category)}`)
                      }
                    >
                      <span>{category}</span>
                      <span style={{ color: "var(--text-muted)" }}>{count}</span>
                    </button>
                  ))}
                </div>
              )}

              <hr style={{ border: "none", borderTop: "1px solid var(--border-color)", margin: "18px 0" }} />

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "8px",
                  marginBottom: "6px",
                }}
              >
                <h3 style={{ margin: 0, fontSize: "14px" }}>Google Storage</h3>
                {!loadingStorage && (
                  <span
                    className={`status-badge ${
                      googleAccounts.some((acc) => acc.isActive)
                        ? "status-archived"
                        : "status-pending"
                    }`}
                  >
                    {googleAccounts.some((acc) => acc.isActive)
                      ? "Connected"
                      : "Not Connected"}
                  </span>
                )}
              </div>
              <p style={{ margin: "0 0 12px", fontSize: "13px", color: "var(--text-secondary)" }}>
                {loadingStorage
                  ? "Checking connected Google Drive account..."
                  : googleAccounts.some((acc) => acc.isActive)
                    ? `Active Drive: ${
                        (googleAccounts.find((acc) => acc.isActive) || googleAccounts[0])?.email
                      }`
                    : "Connect a Google account to store archived posts in Google Docs."}
              </p>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ width: "100%" }}
                onClick={() => navigate("/settings")}
              >
                Open Storage Settings
              </button>
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}
