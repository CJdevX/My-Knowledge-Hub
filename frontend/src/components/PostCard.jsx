import { useEffect, useState } from "react";
import { getFileUrl, getPostContent, getPostDocImageUrl } from "../services/postService";
import { formatDate, formatPlatformLabel } from "../utils/formatters";
import { RichPostContent } from "./RichPostContent";
import { StatusBadge } from "./StatusBadge";
import { TagChip } from "./TagChip";

const stripTrailingSourceLine = (text, sourceUrl) => {
  if (!text || !sourceUrl) return text || "";
  const suffix = `\n\nSource: ${sourceUrl}`;
  return text.endsWith(suffix) ? text.slice(0, -suffix.length).trim() : text;
};

const extractDocContentAndImages = (docData, postId, sourceUrl) => {
  const paragraphs = Array.isArray(docData?.paragraphs) ? docData.paragraphs : [];
  if (paragraphs.length === 0) {
    return {
      text: stripTrailingSourceLine(docData?.text || "", sourceUrl),
      images: [],
    };
  }

  const lines = [];
  const docImages = [];
  let imageCounter = 0;

  for (const para of paragraphs) {
    const lineText = para.text || "";
    if (sourceUrl && lineText.trim() === `Source: ${sourceUrl}`) {
      continue;
    }
    if (lineText.trim()) {
      lines.push(lineText);
    }
    if (Array.isArray(para.images)) {
      for (const img of para.images) {
        imageCounter += 1;
        const markerId = String(imageCounter);
        lines.push(`[[image:${markerId}]]`);
        docImages.push({
          markerId,
          url: getPostDocImageUrl(postId, img.objectId, imageCounter - 1),
          fileName: img.alt || `Embedded image ${imageCounter}`,
        });
      }
    }
  }

  return {
    text: lines.join("\n\n").trim(),
    images: docImages,
  };
};

export function PostCard({
  post,
  onTagClick,
  onOpenPost,
  showFullContent = false,
}) {
  const postId = post.id || post._id;
  const tags = Array.isArray(post.tags) ? post.tags : [];
  const imageFileIds = Array.isArray(post.imageFileIds) ? post.imageFileIds : [];
  const shouldFetchRemote =
    showFullContent && !post.content && Boolean(post.storage?.documentId || post.googleDocId);

  const [remoteState, setRemoteState] = useState(null);

  useEffect(() => {
    if (!shouldFetchRemote) {
      return undefined;
    }

    let active = true;

    getPostContent(postId)
      .then((res) => {
        if (!active) return;
        const extracted = extractDocContentAndImages(
          res?.data,
          postId,
          post.source?.url || post.sourceUrl
        );
        setRemoteState({
          postId,
          text: extracted.text,
          docImages: extracted.images,
          error: "",
        });
      })
      .catch((err) => {
        if (!active) return;
        setRemoteState({
          postId,
          text: "",
          docImages: [],
          error: err.message || "Unable to load content from Google Docs.",
        });
      });

    return () => {
      active = false;
    };
  }, [post.source?.url, post.sourceUrl, postId, shouldFetchRemote]);

  const isRemoteForCurrentPost = remoteState?.postId === postId;
  const loadingRemote = shouldFetchRemote && !isRemoteForCurrentPost;
  const remoteError = isRemoteForCurrentPost ? remoteState.error : "";
  const resolvedContent =
    post.content || (isRemoteForCurrentPost ? remoteState.text : "");

  const cardImages =
    isRemoteForCurrentPost && remoteState.docImages?.length > 0
      ? remoteState.docImages
      : Array.isArray(post.images) && post.images.length > 0
        ? post.images
        : imageFileIds.map((fileId, idx) => ({
            url: getFileUrl(fileId),
            fileName: `Image ${idx + 1}`,
          }));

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
          ) : resolvedContent || cardImages.length > 0 ? (
            <RichPostContent
              postId={postId}
              content={resolvedContent}
              images={cardImages}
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
