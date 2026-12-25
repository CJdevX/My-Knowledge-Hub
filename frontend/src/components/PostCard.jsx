import { useEffect, useState } from "react";
import { getPostContent } from "../services/postService";
import { formatDate, formatPlatformLabel } from "../utils/formatters";
import { RichPostContent } from "./RichPostContent";
import { StatusBadge } from "./StatusBadge";
import { TagChip } from "./TagChip";

const stripTrailingSourceLine = (text, sourceUrl) => {
  if (!text || !sourceUrl) return text || "";
  const suffix = `\n\nSource: ${sourceUrl}`;
  return text.endsWith(suffix) ? text.slice(0, -suffix.length).trim() : text;
};

export function PostCard({
  post,
  onTagClick,
  onOpenPost,
  showFullContent = false,
}) {
  const tags = Array.isArray(post.tags) ? post.tags : [];
  const shouldFetchRemote =
    showFullContent && !post.content && Boolean(post.storage?.documentId);

  const [remoteState, setRemoteState] = useState(null);

  useEffect(() => {
    if (!shouldFetchRemote) {
      return undefined;
    }

    let active = true;

    getPostContent(post._id)
      .then((res) => {
        if (!active) return;
        const rawText = res?.data?.text || "";
        setRemoteState({
          postId: post._id,
          text: stripTrailingSourceLine(rawText, post.source?.url),
          error: "",
        });
      })
      .catch((err) => {
        if (!active) return;
        setRemoteState({
          postId: post._id,
          text: "",
          error: err.message || "Unable to load archived content from Google Docs.",
        });
      });

    return () => {
      active = false;
    };
  }, [post._id, post.source?.url, shouldFetchRemote]);

  const isRemoteForCurrentPost = remoteState?.postId === post._id;
  const loadingRemote = shouldFetchRemote && !isRemoteForCurrentPost;
  const remoteError = isRemoteForCurrentPost ? remoteState.error : "";
  const resolvedContent =
    post.content || (isRemoteForCurrentPost ? remoteState.text : "");

  return (
    <article className="post-item">
      <div className="post-item-top">
        <div>
          {onOpenPost ? (
            <button
              type="button"
              className="post-title-btn"
              onClick={() => onOpenPost(post)}
            >
              {post.isFavorite ? "★ " : ""}
              {post.title}
            </button>
          ) : (
            <h3 className="post-item-title">
              {post.isFavorite ? "★ " : ""}
              {post.title}
            </h3>
          )}

          <div className="post-item-meta">
            <span>Source: {formatPlatformLabel(post.source?.platform)}</span>
            <span>•</span>
            <span>{formatDate(post.createdAt)}</span>
            {post.category && (
              <>
                <span>•</span>
                <span>{post.category}</span>
              </>
            )}
          </div>
        </div>
        <StatusBadge status={post.status} />
      </div>

      {showFullContent && (
        <div className="post-card-content">
          {loadingRemote ? (
            <p className="post-card-content-muted">Loading full content...</p>
          ) : remoteError ? (
            <p className="post-card-content-muted">{remoteError}</p>
          ) : resolvedContent || (Array.isArray(post.images) && post.images.length > 0) ? (
            <RichPostContent
              postId={post._id}
              content={resolvedContent}
              images={post.images}
            />
          ) : (
            <p className="post-card-content-muted">No post content saved yet.</p>
          )}
        </div>
      )}

      {tags.length > 0 && (
        <div className="tag-list">
          {tags.map((tag) => (
            <TagChip
              key={tag}
              label={tag}
              onClick={() => onTagClick?.(tag)}
            />
          ))}
        </div>
      )}

      <div className="post-card-footer">
        <div>
          {post.source?.url && (
            <a
              href={post.source.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              Original source link ↗
            </a>
          )}
        </div>

        {onOpenPost && (
          <button
            type="button"
            className="btn btn-secondary"
            style={{ padding: "5px 12px", fontSize: "13px" }}
            onClick={() => onOpenPost(post)}
          >
            Open Post
          </button>
        )}
      </div>
    </article>
  );
}
