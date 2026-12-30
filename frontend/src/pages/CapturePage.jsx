import { useEffect, useRef, useState } from "react";
import { TagEditor } from "../components/TagEditor";
import { useRouter } from "../hooks/useRouter";
import { useToast } from "../hooks/useToast";
import { getGoogleAccounts } from "../services/googleService";
import {
  archivePost,
  createPost,
  previewPostUrl,
  updatePost,
} from "../services/postService";
import {
  detectPlatformFromUrl,
  extractHashtagsFromText,
  normalizeTagInput,
} from "../utils/formatters";

const DOCS_SUPPORTED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/gif",
]);

const convertDataUrlToJpeg = (dataUrl) =>
  new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth || img.width;
        canvas.height = img.naturalHeight || img.height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0);
        resolve(canvas.toDataURL("image/jpeg", 0.92));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });

const normalizeImageForGoogleDocs = async (image) => {
  if (!image?.dataUrl) {
    return image;
  }

  const mimeMatch = image.dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/);
  const currentMime = (image.mimeType || mimeMatch?.[1] || "").toLowerCase();
  if (DOCS_SUPPORTED_IMAGE_TYPES.has(currentMime)) {
    return image;
  }

  const convertedDataUrl = await convertDataUrlToJpeg(image.dataUrl);
  if (!convertedDataUrl) {
    return image;
  }

  const updatedName = image.fileName
    ? image.fileName.replace(/\.(webp|avif|bmp|tiff?)$/i, ".jpg")
    : "post-image.jpg";

  return {
    ...image,
    dataUrl: convertedDataUrl,
    mimeType: "image/jpeg",
    fileName: updatedName,
  };
};

export function CapturePage() {
  const { navigate } = useRouter();
  const { addToast } = useToast();

  const [sourceUrl, setSourceUrl] = useState("");
  const [platform, setPlatform] = useState("facebook");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("Uncategorized");
  const [tags, setTags] = useState([]);
  const [tagDraft, setTagDraft] = useState("");
  const [content, setContent] = useState("");
  const [images, setImages] = useState([]);
  const [imageUrlDraft, setImageUrlDraft] = useState("");

  const [extracting, setExtracting] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [previewNotice, setPreviewNotice] = useState(null);
  const [duplicatePost, setDuplicatePost] = useState(null);
  const [formError, setFormError] = useState("");

  // Preserved if metadata creation succeeds but Google Docs archive fails
  const [savedPostId, setSavedPostId] = useState(null);
  const [archivedResult, setArchivedResult] = useState(null);

  const [googleAccounts, setGoogleAccounts] = useState([]);
  const [loadingAccounts, setLoadingAccounts] = useState(true);
  const [selectedAccountId, setSelectedAccountId] = useState("");
  const lastExtractedRef = useRef({ title: "", content: "", imagesRef: null });
  const contentTextareaRef = useRef(null);
  const nextMarkerIdRef = useRef(1);
  const seenAutoTagsRef = useRef(new Set());

  useEffect(() => {
    let active = true;

    getGoogleAccounts()
      .then((res) => {
        if (!active) return;
        const list = (res?.accounts || []).filter((acc) => acc.isActive);
        setGoogleAccounts(list);
        if (list.length > 0) {
          setSelectedAccountId(list[0]._id);
        }
      })
      .catch(() => {
        if (active) {
          setGoogleAccounts([]);
        }
      })
      .finally(() => {
        if (active) {
          setLoadingAccounts(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const resetForm = () => {
    setSourceUrl("");
    setPlatform("facebook");
    setTitle("");
    setCategory("Uncategorized");
    setTags([]);
    setTagDraft("");
    setContent("");
    setImages([]);
    setImageUrlDraft("");
    setPreviewNotice(null);
    setDuplicatePost(null);
    setFormError("");
    setSavedPostId(null);
    setArchivedResult(null);
    lastExtractedRef.current = { title: "", content: "", imagesRef: null };
    nextMarkerIdRef.current = 1;
    seenAutoTagsRef.current = new Set();
  };

  const syncHashtagsFromContent = (textValue, extraTags = []) => {
    const detected = [
      ...(Array.isArray(extraTags) ? extraTags : []),
      ...extractHashtagsFromText(textValue),
    ];

    const newTags = [];
    for (const rawTag of detected) {
      const cleaned = normalizeTagInput(rawTag);
      if (cleaned && !seenAutoTagsRef.current.has(cleaned)) {
        seenAutoTagsRef.current.add(cleaned);
        newTags.push(cleaned);
      }
    }

    if (newTags.length > 0) {
      setTags((prev) => {
        const merged = [...prev];
        for (const tag of newTags) {
          if (!merged.includes(tag)) {
            merged.push(tag);
          }
        }
        return merged;
      });
    }
  };

  const handleContentChange = (value) => {
    setContent(value);
    syncHashtagsFromContent(value);
  };

  const handleUrlChange = (value) => {
    setSourceUrl(value);
    setDuplicatePost(null);
    if (value.trim()) {
      setPlatform(detectPlatformFromUrl(value.trim()));
    }
  };

  const handleExtractPreview = async (event) => {
    event.preventDefault();
    setFormError("");
    setPreviewNotice(null);
    setDuplicatePost(null);

    const trimmedUrl = sourceUrl.trim();
    if (!trimmedUrl) {
      setFormError("Paste a post URL first, or enter details manually below.");
      return;
    }

    setExtracting(true);
    try {
      const response = await previewPostUrl(trimmedUrl);
      const data = response.data || {};

      if (data.url) {
        setSourceUrl(data.url);
      }
      if (data.platform) {
        setPlatform(data.platform);
      }
      const prevExtracted = lastExtractedRef.current;
      let nextExtractedTitle = prevExtracted.title;
      let nextExtractedContent = prevExtracted.content;
      let nextExtractedImages = prevExtracted.imagesRef;

      if (data.title && (!title.trim() || title === prevExtracted.title)) {
        setTitle(data.title);
        nextExtractedTitle = data.title;
      }
      if (data.content && (!content.trim() || content === prevExtracted.content)) {
        setContent(data.content);
        nextExtractedContent = data.content;
      }
      if (data.content || (Array.isArray(data.tags) && data.tags.length > 0)) {
        syncHashtagsFromContent(data.content || "", data.tags || []);
      }
      if (
        Array.isArray(data.images) &&
        data.images.length > 0 &&
        (images.length === 0 || images === prevExtracted.imagesRef)
      ) {
        const preparedImages = await Promise.all(
          data.images.map(async (img, idx) => {
            const normalized = await normalizeImageForGoogleDocs(img);
            return {
              ...normalized,
              markerId: normalized.markerId || String(idx + 1),
            };
          })
        );
        const maxNumericId = preparedImages.reduce((max, item) => {
          const parsed = Number(item.markerId);
          return Number.isInteger(parsed) && parsed > max ? parsed : max;
        }, preparedImages.length);
        nextMarkerIdRef.current = Math.max(nextMarkerIdRef.current, maxNumericId + 1);
        setImages(preparedImages);
        nextExtractedImages = preparedImages;
      }

      lastExtractedRef.current = {
        title: nextExtractedTitle,
        content: nextExtractedContent,
        imagesRef: nextExtractedImages,
      };
      if (data.duplicatePost) {
        setDuplicatePost(data.duplicatePost);
      }

      setPreviewNotice({
        type: data.extracted ? "info" : "warning",
        message: data.extractionMessage,
      });
    } catch (err) {
      setFormError(err.message || "Failed to inspect URL");
    } finally {
      setExtracting(false);
    }
  };

  const buildFinalTags = () => {
    const pending = normalizeTagInput(tagDraft);
    if (pending && !tags.includes(pending)) {
      const merged = [...tags, pending];
      setTags(merged);
      setTagDraft("");
      return merged;
    }
    return tags;
  };

  const handleImageFilesChange = async (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    if (!files.length) return;

    const remainingSlots = Math.max(0, 10 - images.length);
    if (remainingSlots === 0) {
      addToast("Maximum 10 images per post", "error");
      return;
    }

    const validFiles = files.slice(0, remainingSlots).filter((file) => {
      if (!file.type.startsWith("image/")) {
        addToast(`Skipped non-image file: ${file.name}`, "error");
        return false;
      }
      if (file.size > 10 * 1024 * 1024) {
        addToast(`Image exceeds 10 MB limit: ${file.name}`, "error");
        return false;
      }
      return true;
    });

    const readAsDataUrl = (file) =>
      new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () =>
          resolve({
            url: "",
            dataUrl: typeof reader.result === "string" ? reader.result : "",
            mimeType: file.type,
            fileName: file.name,
          });
        reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
        reader.readAsDataURL(file);
      });

    try {
      const loaded = await Promise.all(
        validFiles.map(async (file) => {
          const normalized = await readAsDataUrl(file).then(normalizeImageForGoogleDocs);
          const markerId = String(nextMarkerIdRef.current);
          nextMarkerIdRef.current += 1;
          return { ...normalized, markerId };
        })
      );
      setImages((prev) => [...prev, ...loaded]);
    } catch (err) {
      addToast(err.message || "Failed to read selected image", "error");
    }
  };

  const handleAddImageUrl = () => {
    const trimmed = imageUrlDraft.trim();
    if (!trimmed) return;

    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        addToast("Image URL must use HTTP or HTTPS", "error");
        return;
      }
      if (images.length >= 10) {
        addToast("Maximum 10 images per post", "error");
        return;
      }
      const markerId = String(nextMarkerIdRef.current);
      nextMarkerIdRef.current += 1;
      setImages((prev) => [
        ...prev,
        {
          markerId,
          url: parsed.toString(),
          dataUrl: "",
          mimeType: "",
          fileName: "",
        },
      ]);
      setImageUrlDraft("");
    } catch {
      addToast("Enter a valid HTTP or HTTPS image URL", "error");
    }
  };

  const handleRemoveImage = (indexToRemove) => {
    const removed = images[indexToRemove];
    setImages((prev) => prev.filter((_, idx) => idx !== indexToRemove));

    if (removed?.markerId) {
      const escapedId = removed.markerId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const markerPattern = new RegExp(`\\n*\\[\\[image:${escapedId}\\]\\]\\n*`, "g");
      setContent((prev) => prev.replace(markerPattern, "\n\n").trim());
    }
  };

  const insertMarkerAtCursor = (markerId) => {
    const token = `[[image:${markerId}]]`;
    const textarea = contentTextareaRef.current;

    if (!textarea) {
      setContent((prev) => (prev.trim() ? `${prev.trim()}\n\n${token}` : token));
      return;
    }

    const start = textarea.selectionStart ?? content.length;
    const end = textarea.selectionEnd ?? content.length;
    const before = content.slice(0, start);
    const after = content.slice(end);

    const leading =
      before.length === 0
        ? ""
        : before.endsWith("\n\n")
          ? ""
          : before.endsWith("\n")
            ? "\n"
            : "\n\n";
    const trailing =
      after.length === 0
        ? ""
        : after.startsWith("\n\n")
          ? ""
          : after.startsWith("\n")
            ? "\n"
            : "\n\n";

    const insertion = `${leading}${token}${trailing}`;
    const updated = `${before}${insertion}${after}`;
    setContent(updated);

    const nextCaret = before.length + insertion.length;
    requestAnimationFrame(() => {
      if (contentTextareaRef.current) {
        contentTextareaRef.current.focus();
        contentTextareaRef.current.setSelectionRange(nextCaret, nextCaret);
      }
    });

    addToast(`Inserted ${token} at cursor`);
  };

  const handleArchiveSubmit = async (event) => {
    event.preventDefault();
    setFormError("");

    const trimmedTitle = title.trim();
    const trimmedContent = content.trim();
    const trimmedUrl = sourceUrl.trim();
    const finalTags = buildFinalTags();

    if (!trimmedTitle) {
      setFormError("Post title is required.");
      return;
    }

    if (!trimmedContent) {
      setFormError("Post content is required to create the Google Docs archive.");
      return;
    }

    setSubmitting(true);
    try {
      const metadataPayload = {
        title: trimmedTitle,
        content: trimmedContent,
        category: category.trim() || "Uncategorized",
        tags: finalTags,
        images,
        source: {
          platform,
          url: trimmedUrl || null,
        },
      };

      let postId = savedPostId;
      if (!postId) {
        const created = await createPost(metadataPayload);
        postId = created.data?._id;
        setSavedPostId(postId);
      } else {
        await updatePost(postId, metadataPayload);
      }

      const archived = await archivePost(
        postId,
        trimmedContent,
        selectedAccountId || null,
        images
      );
      setArchivedResult(archived.data);
      addToast("Post archived to Google Docs");
    } catch (err) {
      setFormError(err.message || "Failed to archive post");
      addToast(err.message || "Archive failed", "error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Content Capture</h1>
          <p className="page-subtitle">
            Paste a Facebook, Telegram, or web link to preview, edit manually, and archive into Google Docs.
          </p>
        </div>

        <button
          type="button"
          className="btn btn-secondary"
          onClick={resetForm}
          disabled={extracting || submitting}
        >
          Reset Form
        </button>
      </div>

      {archivedResult ? (
        <div className="card">
          <div className="alert alert-success" role="status">
            <strong>Archived successfully:</strong> &ldquo;{archivedResult.title}&rdquo; was saved to Google Docs
            {archivedResult.accountEmail ? ` (${archivedResult.accountEmail})` : ""}.
          </div>

          <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
            {archivedResult.postId && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => navigate(`/posts/${archivedResult.postId}`)}
              >
                Read Archived Post
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => navigate("/library")}
            >
              Open Knowledge Library
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={resetForm}
            >
              Capture Another Post
            </button>
          </div>
        </div>
      ) : (
        <div style={{ display: "grid", gap: "18px" }}>
          <section className="card">
            <h2 className="section-title" style={{ marginBottom: "8px" }}>
              1. Source Link Extraction (Optional)
            </h2>
            <p style={{ margin: "0 0 12px", fontSize: "13px", color: "var(--text-secondary)" }}>
              Private or login-gated Facebook posts may block automatic preview. If extraction is unavailable, fill in the editable fields below directly.
            </p>

            <form className="capture-url-row" onSubmit={handleExtractPreview}>
              <input
                type="url"
                className="form-input"
                placeholder="https://www.facebook.com/... or https://t.me/..."
                value={sourceUrl}
                onChange={(e) => handleUrlChange(e.target.value)}
                aria-label="Source post URL"
              />
              <button
                type="submit"
                className="btn btn-secondary"
                disabled={extracting || submitting}
                style={{ flexShrink: 0 }}
              >
                {extracting ? "Extracting..." : "Extract Preview"}
              </button>
            </form>

            {duplicatePost && (
              <div className="alert alert-warning" style={{ marginTop: "12px", marginBottom: 0 }}>
                <strong>Duplicate URL detected:</strong> Already saved as &ldquo;{duplicatePost.title}&rdquo; ({duplicatePost.status}).{" "}
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => navigate("/library")}
                >
                  View Library
                </button>
              </div>
            )}

            {previewNotice && (
              <div
                className={`alert alert-${previewNotice.type === "info" ? "info" : "warning"}`}
                style={{ marginTop: "12px", marginBottom: 0 }}
              >
                {previewNotice.message}
              </div>
            )}
          </section>

          <section className="card">
            <h2 className="section-title" style={{ marginBottom: "14px" }}>
              2. Editable Archive Preview
            </h2>

            {formError && (
              <div className="alert alert-error" role="alert">
                {formError}{" "}
                {savedPostId && (
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => navigate("/settings")}
                  >
                    Check Google Settings
                  </button>
                )}
              </div>
            )}

            <form className="form-stack" onSubmit={handleArchiveSubmit}>
              <div className="form-group">
                <label className="form-label" htmlFor="capture-title">
                  Title *
                </label>
                <input
                  id="capture-title"
                  type="text"
                  className="form-input"
                  placeholder="Descriptive title for this knowledge item"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                />
              </div>

              <div className="capture-grid">
                <div className="form-group">
                  <label className="form-label" htmlFor="capture-platform">
                    Source Platform
                  </label>
                  <select
                    id="capture-platform"
                    className="form-input"
                    value={platform}
                    onChange={(e) => setPlatform(e.target.value)}
                  >
                    <option value="facebook">Facebook</option>
                    <option value="telegram">Telegram</option>
                    <option value="website">Website</option>
                    <option value="other">Other</option>
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="capture-category">
                    Category
                  </label>
                  <input
                    id="capture-category"
                    type="text"
                    className="form-input"
                    placeholder="Uncategorized"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                  />
                </div>
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="capture-tags">
                  Tags
                </label>
                <TagEditor
                  tags={tags}
                  draft={tagDraft}
                  onDraftChange={setTagDraft}
                  onTagsChange={setTags}
                />
              </div>

              {!loadingAccounts && googleAccounts.length === 0 ? (
                <div className="alert alert-warning" style={{ marginBottom: 0 }}>
                  <strong>Google account not connected:</strong> Connect a Google account in{" "}
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => navigate("/settings")}
                  >
                    Settings
                  </button>{" "}
                  before archiving to Google Docs.
                </div>
              ) : googleAccounts.length > 0 ? (
                <div className="form-group">
                  <label className="form-label" htmlFor="capture-google-account">
                    Destination Google Account
                  </label>
                  <select
                    id="capture-google-account"
                    className="form-input"
                    value={selectedAccountId}
                    onChange={(e) => setSelectedAccountId(e.target.value)}
                  >
                    {googleAccounts.map((acc, index) => (
                      <option key={acc._id} value={acc._id}>
                        {acc.email}
                        {index === 0 ? " (Primary)" : ""}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}

              <div className="form-group">
                <label className="form-label" htmlFor="capture-content">
                  Post Content (Archived to Google Docs) *
                </label>
                <textarea
                  ref={contentTextareaRef}
                  id="capture-content"
                  className="form-textarea"
                  placeholder="Paste or type the full post text to preserve in Google Docs..."
                  value={content}
                  onChange={(e) => handleContentChange(e.target.value)}
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="capture-images-file">
                  Post Images (Embedded in Google Docs at marker position)
                </label>
                <p style={{ margin: "0 0 8px", fontSize: "12px", color: "var(--text-secondary)" }}>
                  Place <code>[[image:1]]</code>, <code>[[image:2]]</code>, etc. in Post Content—or click inside Post Content and press <strong>Insert at cursor</strong>—to embed each image at that exact spot (top, middle, or bottom). Images without a marker are added at the end.
                </p>

                {images.length > 0 && (
                  <div className="capture-image-list">
                    {images.map((img, idx) => {
                      const markerId = img.markerId || String(idx + 1);
                      return (
                        <div key={`${img.url || img.fileName || "img"}-${markerId}-${idx}`} className="capture-image-card">
                          <span className="capture-image-badge">[[image:{markerId}]]</span>
                          <img
                            src={img.dataUrl || img.url}
                            alt={img.fileName || `Post image ${idx + 1}`}
                            referrerPolicy="no-referrer"
                          />
                          <div className="capture-image-actions">
                            <button
                              type="button"
                              className="capture-image-insert"
                              onClick={() => insertMarkerAtCursor(markerId)}
                            >
                              Insert at cursor
                            </button>
                            <button
                              type="button"
                              className="capture-image-remove"
                              onClick={() => handleRemoveImage(idx)}
                              aria-label={`Remove image ${idx + 1}`}
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
                  <label className="btn btn-secondary" htmlFor="capture-images-file" style={{ cursor: "pointer" }}>
                    + Upload Image
                  </label>
                  <input
                    id="capture-images-file"
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={handleImageFilesChange}
                    style={{ display: "none" }}
                  />

                  <input
                    type="url"
                    className="form-input"
                    style={{ flex: 1, minWidth: "220px" }}
                    placeholder="Or paste an image URL (https://...)"
                    value={imageUrlDraft}
                    onChange={(e) => setImageUrlDraft(e.target.value)}
                    aria-label="Image URL"
                  />
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={handleAddImageUrl}
                    disabled={!imageUrlDraft.trim()}
                  >
                    Add Image URL
                  </button>
                </div>
              </div>

              <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", marginTop: "6px" }}>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={submitting || extracting || Boolean(duplicatePost)}
                >
                  {submitting
                    ? "Archiving to Google Docs..."
                    : savedPostId
                      ? "Retry Archive to Google Docs"
                      : "Save & Archive to Google Docs"}
                </button>

                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => navigate("/library")}
                  disabled={submitting}
                >
                  Cancel
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
