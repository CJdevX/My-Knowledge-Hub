import { useMemo, useState } from "react";
import { EmptyState } from "../components/EmptyState";
import { LoadingSpinner } from "../components/LoadingSpinner";
import { PostCard } from "../components/PostCard";
import { usePosts } from "../hooks/usePosts";
import { useRouter } from "../hooks/useRouter";

const STATUS_TABS = [
  { value: "", label: "All" },
  { value: "archived", label: "Synced to Docs" },
  { value: "pending", label: "Pending" },
  { value: "failed", label: "Failed" },
];

export function LibraryPage() {
  const { search, navigate } = useRouter();
  const [statusFilter, setStatusFilter] = useState("");
  const [platformFilter, setPlatformFilter] = useState("");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [showHiddenArchived, setShowHiddenArchived] = useState(false);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [sortOrder, setSortOrder] = useState("newest");
  const [page, setPage] = useState(1);

  const { activeTagQuery, activeKeywordQuery, activeCategoryQuery } = useMemo(() => {
    const params = new URLSearchParams(search);
    return {
      activeTagQuery: (params.get("tag") || "").trim(),
      activeKeywordQuery: (params.get("q") || "").trim(),
      activeCategoryQuery: (params.get("category") || "").trim(),
    };
  }, [search]);

  const { posts, totalPosts, totalPages, loading, error, refetch } = usePosts({
    tagQuery: activeTagQuery,
    keywordQuery: activeKeywordQuery,
    category: activeCategoryQuery,
    page,
    limit: 12,
    status: statusFilter,
    platform: platformFilter,
    favorite: favoritesOnly,
    archived: showHiddenArchived ? "true" : "false",
    dateFrom,
    dateTo,
    sort: sortOrder,
  });

  const hasActiveFilters = Boolean(
    activeTagQuery ||
      activeKeywordQuery ||
      activeCategoryQuery ||
      statusFilter ||
      platformFilter ||
      favoritesOnly ||
      showHiddenArchived ||
      dateFrom ||
      dateTo ||
      sortOrder !== "newest"
  );

  const clearAllFilters = () => {
    setStatusFilter("");
    setPlatformFilter("");
    setFavoritesOnly(false);
    setShowHiddenArchived(false);
    setDateFrom("");
    setDateTo("");
    setSortOrder("newest");
    setPage(1);
    if (activeTagQuery || activeKeywordQuery || activeCategoryQuery) {
      navigate("/library");
    }
  };

  const subtitleParts = [];
  if (activeTagQuery) subtitleParts.push(`tags: ${activeTagQuery}`);
  if (activeKeywordQuery) subtitleParts.push(`search: "${activeKeywordQuery}"`);
  if (activeCategoryQuery) subtitleParts.push(`category: ${activeCategoryQuery}`);

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Knowledge Library</h1>
          <p className="page-subtitle">
            {subtitleParts.length > 0
              ? `Filtering by ${subtitleParts.join(" • ")} (${totalPosts} found)`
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

          <input
            type="date"
            className="filter-select"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPage(1);
            }}
            aria-label="Filter from date"
            title="From date"
          />

          <input
            type="date"
            className="filter-select"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setPage(1);
            }}
            aria-label="Filter to date"
            title="To date"
          />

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

          <button
            type="button"
            className={`filter-pill ${showHiddenArchived ? "active" : ""}`}
            onClick={() => {
              setShowHiddenArchived((prev) => !prev);
              setPage(1);
            }}
          >
            Archived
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
              ? "Try adjusting your search or filters to see more posts."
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

          {!activeTagQuery && !activeKeywordQuery && totalPages > 1 && (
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
