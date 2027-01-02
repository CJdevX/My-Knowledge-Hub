import { useMemo, useState } from "react";
import { EmptyState } from "../components/EmptyState";
import { LoadingSpinner } from "../components/LoadingSpinner";
import { PostCard } from "../components/PostCard";
import { usePosts } from "../hooks/usePosts";
import { useRouter } from "../hooks/useRouter";

export function LibraryPage() {
  const { search, navigate } = useRouter();
  const [platformFilter, setPlatformFilter] = useState("");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [tagMode, setTagMode] = useState("OR");
  const [sortOrder, setSortOrder] = useState("newest");
  const [page, setPage] = useState(1);

  const activeTagQuery = useMemo(() => {
    const params = new URLSearchParams(search);
    return (params.get("tag") || "").trim();
  }, [search]);

  const { posts, totalPosts, totalPages, loading, error, refetch } = usePosts({
    tagQuery: activeTagQuery,
    mode: tagMode,
    page,
    limit: 12,
    platform: platformFilter,
    favorite: favoritesOnly,
    sort: sortOrder,
  });

  const hasActiveFilters = Boolean(
    activeTagQuery ||
      platformFilter ||
      favoritesOnly ||
      sortOrder !== "newest"
  );

  const clearAllFilters = () => {
    setPlatformFilter("");
    setFavoritesOnly(false);
    setSortOrder("newest");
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
              ? `Searching by tags: ${activeTagQuery} (${totalPosts} found)`
              : `Browse and read your saved posts (${totalPosts} total).`}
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
        <div className="filter-controls" style={{ width: "100%", justifyContent: "space-between" }}>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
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

            <select
              className="filter-select"
              value={sortOrder}
              onChange={(e) => {
                setSortOrder(e.target.value);
                setPage(1);
              }}
              aria-label="Sort posts"
            >
              <option value="newest">Newest First</option>
              <option value="oldest">Oldest First</option>
            </select>

            {activeTagQuery && (
              <select
                className="filter-select"
                value={tagMode}
                onChange={(e) => setTagMode(e.target.value)}
                aria-label="Tag match mode"
              >
                <option value="OR">Match Any Tag (OR)</option>
                <option value="AND">Match All Tags (AND)</option>
              </select>
            )}
          </div>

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
              ? "Try adjusting your tag search or filters to see more posts."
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
                key={post.id || post._id}
                post={post}
                onOpenPost={(item) => navigate(`/posts/${item.id || item._id}`)}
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
