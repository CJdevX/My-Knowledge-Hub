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
  deletePost,
  getFileUrl,
  getPostById,
  getPostContent,
  getPostDocImageUrl,
  updatePost,
} from "../services/postService";
import { formatDate, formatPlatformLabel, normalizeTagInput } from "../utils/formatters";

function DocInlineImage({ postId, docImage, fallbackFileUrl, fallbackIndex, alt }) {
  const candidates = [];
  if (postId && docImage?.objectId) {
    candidates.push({
      src: getPostDocImageUrl(postId, docImage.objectId, fallbackIndex),
      isApi: true,
    });
  }
  if (fallbackFileUrl) {
    candidates.push({ src: fallbackFileUrl, isApi: true });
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
        {fallbackFileUrl && (
          <a href={fallbackFileUrl} target="_blank" rel="noopener noreferrer">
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

function DocumentParagraph({ item, postId, imageFileIds = [], imageOffset = 0 }) {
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
        const fileId = imageFileIds[globalIdx];
        return (
          <DocInlineImage
            key={img.objectId || `doc-img-${idx}`}
            postId={postId}
            docImage={img}
            fallbackFileUrl={fileId ? getFileUrl(fileId) : ""}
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
  const [editTags, setEditTags] = useState([]);
  const [editContent, setEditContent] = useState("");
  const [tagDraft, setTagDraft] = useState("");
  const [savingMeta, setSavingMeta] = useState(false);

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
        setEditTags(Array.isArray(loadedPost.tags) ? loadedPost.tags : []);

        if (loadedPost.docContent) {
          setDocContent(loadedPost.docContent);
          setEditContent(loadedPost.docContent.text || "");
          return null;
        }

        const docId = loadedPost.storage?.documentId || loadedPost.googleDocId;
        if (docId) {
          setLoadingContent(true);
          return getPostContent(loadedPost.id || loadedPost._id)
            .then((contentRes) => {
              if (active) {
                setDocContent(contentRes.data);
                setEditContent(contentRes.data?.text || "");
              }
            })
            .catch((err) => {
              if (active) {
                setContentError(err.message || "Failed to load content from Google Docs");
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
    const id = post.id || post._id;

    try {
      const res = await updatePost(id, { isFavorite: !post.isFavorite });
      setPost(res.data);
      addToast(res.data.isFavorite ? "Added to favorites" : "Removed from favorites");
    } catch (err) {
      addToast(err.message || "Failed to update favorite status", "error");
    }
  };

  const handleSaveMetadata = async (event) => {
    event.preventDefault();
    if (!post) return;
    const id = post.id || post._id;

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
        tags: finalTags,
      };
      const originalText = (docContent?.text || "").trim();
      if (editContent.trim() && editContent.trim() !== originalText) {
        payload.content = editContent.trim();
      }

      const res = await updatePost(id, payload);
      setPost(res.data);
      setEditTags(res.data.tags || []);
      setTagDraft("");
      setEditingMeta(false);
      addToast("Post updated and synced to Google Drive");
      if (payload.content !== undefined) {
        reloadAll();
      }
    } catch (err) {
      addToast(err.message || "Failed to update post", "error");
    } finally {
      setSavingMeta(false);
    }
  };

  const handleDelete = async () => {
    if (!post) return;
    const id = post.id || post._id;

    setDeleting(true);
    try {
      await deletePost(id);
      addToast("Post deleted from Google Drive and index");
      navigate("/library", { replace: true });
    } catch (err) {
      addToast(err.message || "Failed to delete post", "error");
      setDeleting(false);
    }
  };

  if (loadingPost) {
    return <LoadingSpinner label="Opening saved post..." />;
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

  const currentId = post.id || post._id;
  const tags = Array.isArray(post.tags) ? post.tags : [];
  const imageFileIds = Array.isArray(post.imageFileIds) ? post.imageFileIds : [];
  const attachmentFileIds = Array.isArray(post.attachmentFileIds) ? post.attachmentFileIds : [];
  const documentUrl =
    post.storage?.documentUrl ||
    (post.googleDocId ? `https://docs.google.com/document/d/${post.googleDocId}/edit` : null);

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
            <StatusBadge status={post.status || "archived"} />
          </div>
          <p className="page-subtitle">
            {formatPlatformLabel(post.source?.platform || post.sourceType)} • Saved {formatDate(post.createdAt)}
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
            Edit Metadata &amp; Content
          </h2>
          <form className="form-stack" onSubmit={handleSaveMetadata}>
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
              <h2 className="section-title">Saved Content</h2>
              <button
                type="button"
                className="link-btn"
                style={{ fontSize: "13px" }}
                onClick={reloadAll}
                disabled={loadingContent}
              >
                Refresh
              </button>
            </div>

            {loadingContent ? (
              <LoadingSpinner label="Loading content from Google Docs..." />
            ) : contentError ? (
              <div className="alert alert-error" role="alert">
                {contentError}{" "}
                <button type="button" className="link-btn" onClick={reloadAll}>
                  Retry
                </button>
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
                            postId={currentId}
                            imageFileIds={imageFileIds}
                            imageOffset={offset}
                          />
                        );
                        acc.imageCount += count;
                        return acc;
                      },
                      { elements: [], imageCount: 0 }
                    ).elements}
                    {!hasDocInlineImages && imageFileIds.length > 0 && (
                      <div className="post-image-grid" style={{ marginTop: "16px" }}>
                        {imageFileIds.map((fileId, idx) => (
                          <a
                            key={fileId}
                            href={getFileUrl(fileId)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="post-image-item"
                          >
                            <img
                              src={getFileUrl(fileId)}
                              alt={`${post.title} image ${idx + 1}`}
                              crossOrigin="use-credentials"
                            />
                          </a>
                        ))}
                      </div>
                    )}
                  </>
                ) : fallbackDocText ? (
                  <RichPostContent
                    postId={currentId}
                    content={fallbackDocText}
                    images={imageFileIds.map((fileId, idx) => ({
                      url: getFileUrl(fileId),
                      fileName: `Image ${idx + 1}`,
                    }))}
                  />
                ) : (
                  <p style={{ color: "var(--text-muted)" }}>
                    This Google Doc is currently empty.
                  </p>
                )}
              </div>
            ) : null}
          </section>

          {attachmentFileIds.length > 0 && (
            <section className="card">
              <h2 className="section-title" style={{ marginBottom: "10px" }}>
                Attachments ({attachmentFileIds.length})
              </h2>
              <div className="post-list">
                {attachmentFileIds.map((fileId, idx) => (
                  <div
                    key={fileId}
                    className="post-item"
                    style={{
                      padding: "12px",
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                    }}
                  >
                    <strong>Attachment {idx + 1}</strong>
                    <a
                      href={getFileUrl(fileId)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-secondary"
                      style={{ padding: "5px 12px", fontSize: "13px" }}
                    >
                      Open / Download ↗
                    </a>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        <aside style={{ display: "grid", gap: "18px" }}>
          <section className="card">
            <h2 className="section-title" style={{ marginBottom: "12px" }}>
              Metadata
            </h2>
            <div className="meta-list">
              <div className="meta-row">
                <strong>Source Platform</strong>
                <span>{formatPlatformLabel(post.source?.platform || post.sourceType)}</span>
              </div>
              <div className="meta-row">
                <strong>Created</strong>
                <span>{formatDate(post.createdAt)}</span>
              </div>
              <div className="meta-row">
                <strong>Last Updated</strong>
                <span>{formatDate(post.updatedAt)}</span>
              </div>
              {(post.source?.url || post.sourceUrl) && (
                <div className="meta-row">
                  <strong>Original Source</strong>
                  <a
                    href={post.source?.url || post.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ wordBreak: "break-all" }}
                  >
                    Open Original Post ↗
                  </a>
                </div>
              )}
              {documentUrl && (
                <div className="meta-row">
                  <strong>Google Docs</strong>
                  <a
                    href={documentUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Open in Google Docs ↗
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
              Deleting removes this entry from your Google Drive KnowledgeHub folder and index.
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
