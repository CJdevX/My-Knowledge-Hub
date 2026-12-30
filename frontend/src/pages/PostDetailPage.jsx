import { useCallback, useEffect, useState } from "react";
import { EmptyState } from "../components/EmptyState";
import { LoadingSpinner } from "../components/LoadingSpinner";
import { RichPostContent } from "../components/RichPostContent";
import { StatusBadge } from "../components/StatusBadge";
import { TagChip } from "../components/TagChip";
import { TagEditor } from "../components/TagEditor";
import { useRouter } from "../hooks/useRouter";
import { useToast } from "../hooks/useToast";
import {
  archiveLibraryPost,
  archivePost,
  deletePost,
  getPostById,
  getPostContent,
  getPostDocImageUrl,
  getPostImageUrl,
  restoreLibraryPost,
  updatePost,
} from "../services/postService";
import { formatDate, formatPlatformLabel, normalizeTagInput } from "../utils/formatters";

function DocInlineImage({ postId, docImage, fallbackPostImage, fallbackIndex, alt }) {
  const candidates = [];
  if (postId && docImage?.objectId) {
    candidates.push({
      src: getPostDocImageUrl(postId, docImage.objectId, fallbackIndex),
      isApi: true,
    });
  }
  if (postId && fallbackPostImage?._id) {
    candidates.push({
      src: getPostImageUrl(postId, fallbackPostImage._id),
      isApi: true,
    });
  }
  if (fallbackPostImage?.url) {
    candidates.push({ src: fallbackPostImage.url, isApi: false });
  }
  if (docImage?.uri) {
    candidates.push({ src: docImage.uri, isApi: false });
  }

  const [attempt, setAttempt] = useState(0);
  const current = candidates[attempt];

  if (candidates.length === 0) {
    return null;
  }

  if (!current) {
    return (
      <div className="post-image-fallback reader-inline-image">
        <span>Embedded image preview unavailable.</span>
        {docImage?.uri && (
          <a href={docImage.uri} target="_blank" rel="noopener noreferrer">
            Open image ↗
          </a>
        )}
      </div>
    );
  }

  return (
    <a
      href={current.src}
      target="_blank"
      rel="noopener noreferrer"
      className="post-image-item reader-inline-image"
    >
      <img
        src={current.src}
        alt={alt}
        referrerPolicy="no-referrer"
        {...(current.isApi ? { crossOrigin: "use-credentials" } : {})}
        onError={() => setAttempt((prev) => prev + 1)}
      />
    </a>
  );
}

function DocumentParagraph({ item, postId, postImages = [], imageOffset = 0 }) {
  const text = item.text || "";
  const inlineImages = Array.isArray(item.images) ? item.images : [];

  const renderText = () => {
    if (!text.trim()) {
      return inlineImages.length === 0 ? <div className="reader-spacer" /> : null;
    }

    if (item.isListItem) {
      return <div className="reader-list-item">{text}</div>;
    }

    switch (item.style) {
      case "TITLE":
      case "HEADING_1":
        return <h2>{text}</h2>;
      case "HEADING_2":
      case "SUBTITLE":
        return <h3>{text}</h3>;
      case "HEADING_3":
        return <h4>{text}</h4>;
      default:
        return <p>{text}</p>;
    }
  };

  return (
    <>
      {renderText()}
      {inlineImages.map((img, idx) => {
        const globalIdx = imageOffset + idx;
        return (
          <DocInlineImage
            key={img.objectId || `doc-img-${idx}`}
            postId={postId}
            docImage={img}
            fallbackPostImage={postImages[globalIdx]}
            fallbackIndex={globalIdx}
            alt={img.alt || `Embedded image ${globalIdx + 1}`}
          />
        );
      })}
    </>
  );
}

export function PostDetailPage({ postId }) {
  const { navigate } = useRouter();
  const { addToast } = useToast();

  const [post, setPost] = useState(null);
  const [loadingPost, setLoadingPost] = useState(true);
  const [postError, setPostError] = useState("");

  const [docContent, setDocContent] = useState(null);
  const [loadingContent, setLoadingContent] = useState(false);
  const [contentError, setContentError] = useState("");

  const [editingMeta, setEditingMeta] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editCategory, setEditCategory] = useState("");
  const [editTags, setEditTags] = useState([]);
  const [editContent, setEditContent] = useState("");
  const [tagDraft, setTagDraft] = useState("");
  const [savingMeta, setSavingMeta] = useState(false);
  const [togglingArchive, setTogglingArchive] = useState(false);

  const [manualContent, setManualContent] = useState("");
  const [archiving, setArchiving] = useState(false);

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);

  const reloadAll = useCallback(() => {
    setReloadToken((prev) => prev + 1);
  }, []);

  useEffect(() => {
    let active = true;

    Promise.resolve()
      .then(() => {
        if (active) {
          setLoadingPost(true);
          setPostError("");
          setDocContent(null);
          setContentError("");
        }
        return getPostById(postId);
      })
      .then((res) => {
        if (!active) return null;

        const loadedPost = res.data;
        setPost(loadedPost);
        setEditTitle(loadedPost.title || "");
        setEditCategory(loadedPost.category || "Uncategorized");
        setEditTags(Array.isArray(loadedPost.tags) ? loadedPost.tags : []);
        setEditContent(loadedPost.content || "");
        if (!loadedPost.storage?.documentId && loadedPost.content) {
          setManualContent(loadedPost.content);
        }

        if (loadedPost.storage?.documentId) {
          setLoadingContent(true);
          return getPostContent(loadedPost._id)
            .then((contentRes) => {
              if (active) {
                setDocContent(contentRes.data);
              }
            })
            .catch((err) => {
              if (active) {
                setContentError(err.message || "Failed to load archived content from Google Docs");
              }
            })
            .finally(() => {
              if (active) {
                setLoadingContent(false);
              }
            });
        }

        return null;
      })
      .catch((err) => {
        if (active) {
          setPostError(err.message || "Failed to load post");
        }
      })
      .finally(() => {
        if (active) {
          setLoadingPost(false);
        }
      });

    return () => {
      active = false;
    };
  }, [postId, reloadToken]);

  const handleToggleFavorite = async () => {
    if (!post) return;

    try {
      const res = await updatePost(post._id, { isFavorite: !post.isFavorite });
      setPost(res.data);
      addToast(res.data.isFavorite ? "Added to favorites" : "Removed from favorites");
    } catch (err) {
      addToast(err.message || "Failed to update favorite status", "error");
    }
  };

  const handleSaveMetadata = async (event) => {
    event.preventDefault();
    if (!post) return;

    const trimmedTitle = editTitle.trim();
    if (!trimmedTitle) {
      addToast("Post title cannot be empty", "error");
      return;
    }

    const pendingTag = normalizeTagInput(tagDraft);
    const finalTags =
      pendingTag && !editTags.includes(pendingTag)
        ? [...editTags, pendingTag]
        : editTags;

    setSavingMeta(true);
    try {
      const payload = {
        title: trimmedTitle,
        category: editCategory.trim() || "Uncategorized",
        tags: finalTags,
      };
      if (editContent.trim() !== (post.content || "").trim()) {
        payload.content = editContent.trim();
      }
      const res = await updatePost(post._id, payload);
      setPost(res.data);
      setEditTags(res.data.tags || []);
      setEditContent(res.data.content || "");
      setTagDraft("");
      setEditingMeta(false);
      if (res.docSyncWarning) {
        addToast(`Saved locally (Google Doc sync: ${res.docSyncWarning})`, "error");
      } else {
        addToast("Post updated and synced");
      }
      if (payload.content !== undefined) {
        reloadAll();
      }
    } catch (err) {
      addToast(err.message || "Failed to update post", "error");
    } finally {
      setSavingMeta(false);
    }
  };

  const handleArchiveNow = async (event) => {
    event.preventDefault();
    if (!post || !manualContent.trim()) {
      addToast("Enter post content to archive to Google Docs", "error");
      return;
    }

    setArchiving(true);
    try {
      await archivePost(post._id, manualContent.trim());
      addToast("Post archived to Google Docs");
      setManualContent("");
      reloadAll();
    } catch (err) {
      addToast(err.message || "Archive failed", "error");
    } finally {
      setArchiving(false);
    }
  };

  const handleToggleArchive = async () => {
    if (!post) return;

    setTogglingArchive(true);
    try {
      const res = post.isArchived
        ? await restoreLibraryPost(post._id)
        : await archiveLibraryPost(post._id);
      setPost(res.data);
      addToast(res.data.isArchived ? "Post moved to Archived" : "Post restored to Library");
    } catch (err) {
      addToast(err.message || "Failed to update archive state", "error");
    } finally {
      setTogglingArchive(false);
    }
  };

  const handleDelete = async () => {
    if (!post) return;

    setDeleting(true);
    try {
      const res = await deletePost(post._id);
      if (res?.data?.driveCleanupWarning) {
        addToast(`Deleted from library (Google Drive: ${res.data.driveCleanupWarning})`, "error");
      } else {
        addToast("Post deleted from library and Google Drive");
      }
      navigate("/library", { replace: true });
    } catch (err) {
      addToast(err.message || "Failed to delete post", "error");
      setDeleting(false);
    }
  };

  if (loadingPost) {
    return <LoadingSpinner label="Opening archived post..." />;
  }

  if (postError || !post) {
    return (
      <EmptyState
        title="Unable to open post"
        description={postError || "This post could not be found."}
        action={
          <div style={{ display: "flex", gap: "10px", justifyContent: "center" }}>
            <button type="button" className="btn btn-secondary" onClick={reloadAll}>
              Retry
            </button>
            <button type="button" className="btn btn-primary" onClick={() => navigate("/library")}>
              Back to Library
            </button>
          </div>
        }
      />
    );
  }

  const tags = Array.isArray(post.tags) ? post.tags : [];
  const images = Array.isArray(post.images) ? post.images : [];
  const rawParagraphs = Array.isArray(docContent?.paragraphs) ? docContent.paragraphs : [];
  const paragraphs = (() => {
    const list = [...rawParagraphs];
    while (list.length > 0) {
      const last = list[list.length - 1];
      const text = (last?.text || "").trim();
      const hasImages = Array.isArray(last?.images) && last.images.length > 0;
      if (hasImages) break;
      if (!text || /^Source:\s*https?:\/\//i.test(text)) {
        list.pop();
        continue;
      }
      break;
    }
    return list;
  })();
  const fallbackDocText = (docContent?.text || "").replace(/\n*Source:\s*https?:\/\/\S+\s*$/i, "").trim();
  const hasDocInlineImages = paragraphs.some(
    (p) => Array.isArray(p.images) && p.images.length > 0
  );

  return (
    <div>
      <div className="page-header">
        <div>
          <button
            type="button"
            className="link-btn"
            style={{ marginBottom: "8px", fontSize: "13px" }}
            onClick={() => navigate("/library")}
          >
            ← Back to Knowledge Library
          </button>
          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            <h1 className="page-title">{post.title}</h1>
            <StatusBadge status={post.status} />
          </div>
          <p className="page-subtitle">
            {formatPlatformLabel(post.source?.platform)} • Saved {formatDate(post.createdAt)}
          </p>
        </div>

        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleToggleFavorite}
          >
            {post.isFavorite ? "★ Favorited" : "☆ Favorite"}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setEditingMeta((prev) => !prev)}
          >
            {editingMeta ? "Close Editor" : "Edit Details"}
          </button>
        </div>
      </div>

      {editingMeta && (
        <section className="card" style={{ marginBottom: "18px" }}>
          <h2 className="section-title" style={{ marginBottom: "12px" }}>
            Edit Metadata &amp; Tags
          </h2>
          <form className="form-stack" onSubmit={handleSaveMetadata}>
            <div className="capture-grid">
              <div className="form-group">
                <label className="form-label" htmlFor="detail-edit-title">
                  Title
                </label>
                <input
                  id="detail-edit-title"
                  type="text"
                  className="form-input"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="detail-edit-category">
                  Category
                </label>
                <input
                  id="detail-edit-category"
                  type="text"
                  className="form-input"
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value)}
                />
              </div>
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="capture-tags">
                Tags
              </label>
              <TagEditor
                tags={editTags}
                draft={tagDraft}
                onDraftChange={setTagDraft}
                onTagsChange={setEditTags}
              />
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="detail-edit-content">
                Content (Syncs to Google Docs)
              </label>
              <textarea
                id="detail-edit-content"
                className="form-textarea"
                value={editContent}
                onChange={(e) => setEditContent(e.target.value)}
              />
            </div>

            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
              <button type="submit" className="btn btn-primary" disabled={savingMeta}>
                {savingMeta ? "Saving..." : "Save Changes"}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setEditingMeta(false)}
                disabled={savingMeta}
              >
                Cancel
              </button>
            </div>
          </form>
        </section>
      )}

      <div className="reader-layout">
        <div style={{ display: "grid", gap: "18px" }}>
          <section className="card">
            <div className="section-header">
              <h2 className="section-title">Archived Content</h2>
              {post.storage?.documentId && (
                <button
                  type="button"
                  className="link-btn"
                  style={{ fontSize: "13px" }}
                  onClick={reloadAll}
                  disabled={loadingContent}
                >
                  Refresh
                </button>
              )}
            </div>

            {images.length > 0 && !hasDocInlineImages && (!post.storage?.documentId || contentError ? false : !paragraphs.length) && (
              <div className="post-image-grid" style={{ marginBottom: "16px" }}>
                {images.map((img, idx) => {
                  const src = img._id
                    ? getPostImageUrl(post._id, img._id)
                    : img.dataUrl || img.url;
                  if (!src) return null;

                  return (
                    <a
                      key={img._id || `detail-img-${idx}`}
                      href={src}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="post-image-item"
                    >
                      <img
                        src={src}
                        alt={img.fileName || `${post.title} image ${idx + 1}`}
                        referrerPolicy="no-referrer"
                      />
                    </a>
                  );
                })}
              </div>
            )}

            {post.storage?.documentId ? (
              loadingContent ? (
                <LoadingSpinner label="Loading archived content from Google Docs..." />
              ) : contentError ? (
                <div>
                  <div className="alert alert-error" role="alert">
                    {contentError}{" "}
                    <button type="button" className="link-btn" onClick={reloadAll}>
                      Retry
                    </button>
                  </div>
                  {(post.content || images.length > 0) && (
                    <div className="reader-body">
                      <RichPostContent
                        postId={post._id}
                        content={post.content || ""}
                        images={images}
                      />
                    </div>
                  )}
                </div>
              ) : docContent ? (
                <div className="reader-body">
                  {paragraphs.length > 0 ? (
                    <>
                      {paragraphs.reduce(
                        (acc, item, idx) => {
                          const offset = acc.imageCount;
                          const count = Array.isArray(item.images) ? item.images.length : 0;
                          acc.elements.push(
                            <DocumentParagraph
                              key={idx}
                              item={item}
                              postId={post._id}
                              postImages={images}
                              imageOffset={offset}
                            />
                          );
                          acc.imageCount += count;
                          return acc;
                        },
                        { elements: [], imageCount: 0 }
                      ).elements}
                      {!hasDocInlineImages && images.length > 0 && (
                        <div className="post-image-grid" style={{ marginTop: "16px" }}>
                          {images.map((img, idx) => {
                            const src = img._id
                              ? getPostImageUrl(post._id, img._id)
                              : img.dataUrl || img.url;
                            if (!src) return null;
                            return (
                              <a
                                key={img._id || `detail-fallback-img-${idx}`}
                                href={src}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="post-image-item"
                              >
                                <img
                                  src={src}
                                  alt={img.fileName || `${post.title} image ${idx + 1}`}
                                  referrerPolicy="no-referrer"
                                />
                              </a>
                            );
                          })}
                        </div>
                      )}
                    </>
                  ) : fallbackDocText ? (
                    <p style={{ whiteSpace: "pre-wrap" }}>{fallbackDocText}</p>
                  ) : post.content || images.length > 0 ? (
                    <RichPostContent
                      postId={post._id}
                      content={post.content || ""}
                      images={images}
                    />
                  ) : (
                    <p style={{ color: "var(--text-muted)" }}>
                      This archived Google Doc is currently empty.
                    </p>
                  )}
                </div>
              ) : null
            ) : (
              <div>
                <div className="alert alert-warning">
                  This item has metadata saved in MongoDB, but its content has not been archived to Google Docs yet.
                </div>
                {(post.content || images.length > 0) && (
                  <div className="reader-body" style={{ marginBottom: "16px" }}>
                    <RichPostContent
                      postId={post._id}
                      content={post.content || ""}
                      images={images}
                    />
                  </div>
                )}
                <form className="form-stack" onSubmit={handleArchiveNow}>
                  <div className="form-group">
                    <label className="form-label" htmlFor="archive-now-content">
                      Post Content
                    </label>
                    <textarea
                      id="archive-now-content"
                      className="form-textarea"
                      placeholder="Paste or type post content to archive to Google Docs..."
                      value={manualContent}
                      onChange={(e) => setManualContent(e.target.value)}
                      required
                    />
                  </div>
                  <div>
                    <button type="submit" className="btn btn-primary" disabled={archiving}>
                      {archiving ? "Archiving..." : "Archive to Google Docs"}
                    </button>
                  </div>
                </form>
              </div>
            )}
          </section>
        </div>

        <aside style={{ display: "grid", gap: "18px" }}>
          <section className="card">
            <h2 className="section-title" style={{ marginBottom: "12px" }}>
              Metadata
            </h2>
            <div className="meta-list">
              <div className="meta-row">
                <strong>Source Platform</strong>
                <span>{formatPlatformLabel(post.source?.platform)}</span>
              </div>
              <div className="meta-row">
                <strong>Category</strong>
                <span>{post.category || "Uncategorized"}</span>
              </div>
              <div className="meta-row">
                <strong>Created</strong>
                <span>{formatDate(post.createdAt)}</span>
              </div>
              <div className="meta-row">
                <strong>Last Updated</strong>
                <span>{formatDate(post.updatedAt)}</span>
              </div>
              {post.source?.url && (
                <div className="meta-row">
                  <strong>Original Source</strong>
                  <a
                    href={post.source.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ wordBreak: "break-all" }}
                  >
                    Open Original Post ↗
                  </a>
                </div>
              )}
            </div>

            <hr style={{ border: "none", borderTop: "1px solid var(--border-color)", margin: "16px 0" }} />

            <h3 style={{ margin: "0 0 8px", fontSize: "13px" }}>Tags</h3>
            {tags.length === 0 ? (
              <p style={{ margin: 0, fontSize: "13px", color: "var(--text-muted)" }}>
                No tags assigned.
              </p>
            ) : (
              <div className="tag-list">
                {tags.map((tag) => (
                  <TagChip
                    key={tag}
                    label={tag}
                    onClick={() => navigate(`/library?tag=${encodeURIComponent(tag)}`)}
                  />
                ))}
              </div>
            )}
          </section>

          <section className="card">
            <h2 className="section-title" style={{ marginBottom: "8px" }}>
              Manage Entry
            </h2>
            <p style={{ margin: "0 0 12px", fontSize: "13px", color: "var(--text-secondary)" }}>
              Archive hides this entry from the main feed without deleting it from Google Drive.
            </p>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ width: "100%", marginBottom: "10px" }}
              disabled={togglingArchive}
              onClick={handleToggleArchive}
            >
              {togglingArchive
                ? "Updating..."
                : post.isArchived
                  ? "Restore to Library"
                  : "Archive Entry"}
            </button>
            <p style={{ margin: "0 0 10px", fontSize: "13px", color: "var(--text-secondary)" }}>
              Deleting removes this entry from MongoDB and Google Drive.
            </p>
            {!confirmDelete ? (
              <button
                type="button"
                className="btn btn-secondary"
                style={{ width: "100%", color: "var(--danger)", borderColor: "#fca5a5" }}
                onClick={() => setConfirmDelete(true)}
              >
                Delete Post
              </button>
            ) : (
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ background: "var(--danger)", flex: 1 }}
                  disabled={deleting}
                  onClick={handleDelete}
                >
                  {deleting ? "Deleting..." : "Confirm Delete"}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={deleting}
                  onClick={() => setConfirmDelete(false)}
                >
                  Cancel
                </button>
              </div>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
