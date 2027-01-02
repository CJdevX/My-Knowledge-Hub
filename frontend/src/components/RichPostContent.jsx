import { useState } from "react";
import { getFileUrl } from "../services/postService";

const resolveImageForMarker = (key, images = []) => {
  const byMarker = images.findIndex((img) => img.markerId && img.markerId === key);
  if (byMarker !== -1) {
    return byMarker;
  }

  if (/^\d+$/.test(key)) {
    const numericIdx = Number(key) - 1;
    if (numericIdx >= 0 && numericIdx < images.length) {
      return numericIdx;
    }
  }

  return -1;
};

const getCandidateSources = (postId, img) => {
  if (!img) return [];
  const sources = [];
  if (img.fileId) {
    sources.push({ src: getFileUrl(img.fileId), isApi: true });
  }
  if (img.dataUrl) {
    sources.push({ src: img.dataUrl, isApi: false });
  }
  if (img.url) {
    sources.push({
      src: img.url,
      isApi: img.url.includes("/api/files/") || img.url.includes("/doc-images/"),
    });
  }
  return sources;
};

function InlinePostImage({ postId, image, alt }) {
  const candidates = getCandidateSources(postId, image);
  const [attempt, setAttempt] = useState(0);

  if (candidates.length === 0) {
    return null;
  }

  const current = candidates[attempt];
  if (!current) {
    const externalUrl = image?.url || candidates[0].src;
    return (
      <div className="post-image-fallback">
        <span>Image preview unavailable.</span>
        {externalUrl && (
          <a href={externalUrl} target="_blank" rel="noopener noreferrer">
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
      className="post-image-item"
    >
      <img
        src={current.src}
        alt={alt}
        loading="lazy"
        referrerPolicy="no-referrer"
        {...(current.isApi ? { crossOrigin: "use-credentials" } : {})}
        onError={() => setAttempt((prev) => prev + 1)}
      />
    </a>
  );
}

export function RichPostContent({ postId, content = "", images = [] }) {
  const safeImages = Array.isArray(images) ? images : [];
  const segments = [];
  const usedIndices = new Set();

  const markerRegex = /\[\[image:([a-zA-Z0-9_-]+)\]\]/g;
  let lastIndex = 0;
  let match;

  while ((match = markerRegex.exec(content)) !== null) {
    const textPart = content.slice(lastIndex, match.index).replace(/^\n+|\n+$/g, "");
    if (textPart.trim()) {
      segments.push({ type: "text", value: textPart });
    }

    const imgIdx = resolveImageForMarker(match[1], safeImages);
    if (imgIdx !== -1) {
      usedIndices.add(imgIdx);
      segments.push({ type: "image", image: safeImages[imgIdx], index: imgIdx });
    }

    lastIndex = match.index + match[0].length;
  }

  const trailingText = content.slice(lastIndex).replace(/^\n+|\n+$/g, "");
  if (trailingText.trim()) {
    segments.push({ type: "text", value: trailingText });
  }

  const unplacedImages = safeImages
    .map((image, index) => ({ image, index }))
    .filter(({ index }) => !usedIndices.has(index));

  return (
    <div className="rich-post-content">
      {segments.map((seg, idx) => {
        if (seg.type === "text") {
          return (
            <div key={`text-${idx}`} className="post-card-content-body">
              {seg.value}
            </div>
          );
        }

        return (
          <InlinePostImage
            key={seg.image._id || `inline-img-${seg.index}-${idx}`}
            postId={postId}
            image={seg.image}
            alt={seg.image.fileName || `Post image ${seg.index + 1}`}
          />
        );
      })}

      {unplacedImages.length > 0 && (
        <div className="post-image-grid">
          {unplacedImages.map(({ image, index }) => (
            <InlinePostImage
              key={image._id || `extra-img-${index}`}
              postId={postId}
              image={image}
              alt={image.fileName || `Post image ${index + 1}`}
            />
          ))}
        </div>
      )}
    </div>
  );
}
