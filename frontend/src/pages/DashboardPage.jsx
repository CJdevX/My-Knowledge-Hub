import { useEffect, useMemo, useState } from "react";
import { EmptyState } from "../components/EmptyState";
import { LoadingSpinner } from "../components/LoadingSpinner";
import { PostCard } from "../components/PostCard";
import { StatCard } from "../components/StatCard";
import { TagChip } from "../components/TagChip";
import { usePosts } from "../hooks/usePosts";
import { useRouter } from "../hooks/useRouter";
import { getGoogleAccounts } from "../services/googleService";

export function DashboardPage() {
  const { navigate } = useRouter();
  const { posts, totalPosts, loading, error, refetch } = usePosts({ limit: 50 });
  const [googleAccounts, setGoogleAccounts] = useState([]);
  const [loadingStorage, setLoadingStorage] = useState(true);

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

  const stats = useMemo(() => {
    const archivedCount = posts.filter((p) => p.status === "archived").length;
    const pendingOrFailed = posts.filter(
      (p) => p.status === "pending" || p.status === "failed"
    ).length;

    const tagCounts = new Map();
    for (const post of posts) {
      for (const tag of post.tags || []) {
        tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1);
      }
    }

    const topTags = [...tagCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10);

    return {
      archivedCount,
      pendingOrFailed,
      uniqueTagsCount: tagCounts.size,
      topTags,
    };
  }, [posts]);

  const recentPosts = posts.slice(0, 5);

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Dashboard</h1>
          <p className="page-subtitle">
            Overview of your archived knowledge, tags, and storage status.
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
          value={loading ? "—" : totalPosts}
          hint="Indexed in MongoDB"
        />
        <StatCard
          label="Archived to Docs"
          value={loading ? "—" : stats.archivedCount}
          hint="Backed up in Google Docs"
        />
        <StatCard
          label="Pending / Attention"
          value={loading ? "—" : stats.pendingOrFailed}
          hint="Awaiting or failed archive"
        />
        <StatCard
          label="Unique Tags"
          value={loading ? "—" : stats.uniqueTagsCount}
          hint="Across recent items"
        />
      </div>

      {loading ? (
        <LoadingSpinner label="Loading dashboard..." />
      ) : (
        <div className="dashboard-grid">
          <section className="card">
            <div className="section-header">
              <h2 className="section-title">Recent Archives</h2>
              <button
                type="button"
                className="link-btn"
                onClick={() => navigate("/library")}
              >
                View all
              </button>
            </div>

            {recentPosts.length === 0 ? (
              <EmptyState
                title="No archived posts yet"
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
                {recentPosts.map((post) => (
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

          <aside className="card">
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

            {stats.topTags.length === 0 ? (
              <p style={{ margin: 0, fontSize: "14px", color: "var(--text-secondary)" }}>
                Tags will appear here as you archive posts.
              </p>
            ) : (
              <div className="tag-list">
                {stats.topTags.map(([tag, count]) => (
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
                  : "Connect a Google account to store archived posts in Google Docs and attachments in Google Drive."}
            </p>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ width: "100%" }}
              onClick={() => navigate("/settings")}
            >
              Open Storage Settings
            </button>
          </aside>
        </div>
      )}
    </div>
  );
}
