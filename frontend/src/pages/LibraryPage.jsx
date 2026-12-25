import { useMemo, useState } from "react";
import { EmptyState } from "../components/EmptyState";
import { LoadingSpinner } from "../components/LoadingSpinner";
import { PostCard } from "../components/PostCard";
import { usePosts } from "../hooks/usePosts";
import { useRouter } from "../hooks/useRouter";

const STATUS_TABS = [
  { value: "", label: "All" },
  { value: "archived", label: "Archived" },
  { value: "pending", label: "Pending" },
  { value: "failed", label: "Failed" },
];

export function LibraryPage() {
  const { search, navigate } = useRouter();
  const [statusFilter, setStatusFilter] = useState("");
  const [platformFilter, setPlatformFilter] = useState("");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [page, setPage] = useState(1);

  const activeTagQuery = useMemo(() => {
    const params = new URLSearchParams(search);
    return (params.get("tag") || "").trim();
  }, [search]);

  const { posts, totalPosts, totalPages, loading, error, refetch } = usePosts({
    tagQuery: activeTagQuery,
    page,
    limit: 12,
    status: statusFilter,
    platform: platformFilter,
    favorite: favoritesOnly,
  });

  const hasActiveFilters = Boolean(
    activeTagQuery || statusFilter || platformFilter || favoritesOnly
  );

  const clearAllFilters = () => {
    setStatusFilter("");
    setPlatformFilter("");
    setFavoritesOnly(false);
    setPage(1);
    if (activeTagQuery) {
      navigate("/library");
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Knowledge Library</h1>
          <p className="page-subtitle">
            {activeTagQuery
              ? `Filtering posts by tags: ${activeTagQuery} (${totalPosts} found)`
              : `Browse and read your archived posts (${totalPosts} total).`}
          </p>
        </div>

        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
          {hasActiveFilters && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={clearAllFilters}
            >
              Clear Filters
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => navigate("/capture")}
          >
            + Capture Post
          </button>
        </div>
      </div>

      <div className="filter-bar">
        <div className="filter-pills" role="group" aria-label="Filter by archive status">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.value || "all"}
              type="button"
              className={`filter-pill ${statusFilter === tab.value ? "active" : ""}`}
              onClick={() => {
                setStatusFilter(tab.value);
                setPage(1);
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="filter-controls">
          <select
            className="filter-select"
            value={platformFilter}
            onChange={(e) => {
              setPlatformFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by source platform"
          >
            <option value="">All Platforms</option>
            <option value="facebook">Facebook</option>
            <option value="telegram">Telegram</option>
            <option value="website">Website</option>
            <option value="other">Other</option>
          </select>

          <button
            type="button"
            className={`filter-pill ${favoritesOnly ? "active" : ""}`}
            onClick={() => {
              setFavoritesOnly((prev) => !prev);
              setPage(1);
            }}
          >
            ★ Favorites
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

      {loading ? (
        <LoadingSpinner label="Loading library..." />
      ) : posts.length === 0 ? (
        <EmptyState
          title={hasActiveFilters ? "No matching posts found" : "Your library is empty"}
          description={
            hasActiveFilters
              ? "Try adjusting your tag or status filters to see more posts."
              : "Capture a post to start building your personal knowledge library."
          }
          action={
            hasActiveFilters ? (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={clearAllFilters}
              >
                Show All Posts
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => navigate("/capture")}
              >
                Capture Post
              </button>
            )
          }
        />
      ) : (
        <>
          <div className="post-list">
            {posts.map((post) => (
              <PostCard
                key={post._id}
                post={post}
                showFullContent
                onOpenPost={(item) => navigate(`/posts/${item._id}`)}
                onTagClick={(tag) => {
                  setPage(1);
                  navigate(`/library?tag=${encodeURIComponent(tag)}`);
                }}
              />
            ))}
          </div>

          {!activeTagQuery && totalPages > 1 && (
            <div className="pagination-bar">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                ← Previous
              </button>
              <span style={{ fontSize: "13px", color: "var(--text-secondary)" }}>
                Page {page} of {totalPages}
              </span>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next →
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
