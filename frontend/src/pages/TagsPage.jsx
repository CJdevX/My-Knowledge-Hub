import { useMemo } from "react";
import { EmptyState } from "../components/EmptyState";
import { LoadingSpinner } from "../components/LoadingSpinner";
import { TagChip } from "../components/TagChip";
import { usePosts } from "../hooks/usePosts";
import { useRouter } from "../hooks/useRouter";

export function TagsPage() {
  const { navigate } = useRouter();
  const { posts, loading, error, refetch } = usePosts({ limit: 100 });

  const tags = useMemo(() => {
    const counts = new Map();
    for (const post of posts) {
      for (const tag of post.tags || []) {
        counts.set(tag, (counts.get(tag) || 0) + 1);
      }
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [posts]);

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Tag Management</h1>
          <p className="page-subtitle">
            Select any tag to filter matching posts in the Knowledge Library.
          </p>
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
        <LoadingSpinner label="Loading tags..." />
      ) : tags.length === 0 ? (
        <EmptyState
          title="No tags yet"
          description="Tags added to captured posts will appear here for quick filtering."
        />
      ) : (
        <div className="card">
          <div className="tag-list">
            {tags.map(([tag, count]) => (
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
        </div>
      )}
    </div>
  );
}
