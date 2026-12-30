/**
 * Formats an ISO date string into a concise readable date.
 */
export const formatDate = (dateValue) => {
  if (!dateValue) {
    return "—";
  }

  const parsed = new Date(dateValue);
  if (Number.isNaN(parsed.getTime())) {
    return "—";
  }

  return parsed.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
};

const PLATFORM_LABELS = {
  facebook: "Facebook",
  telegram: "Telegram",
  website: "Website",
  other: "Other",
};

export const formatPlatformLabel = (platform) =>
  PLATFORM_LABELS[platform] || "Other";

export const getInitials = (name, email) => {
  const source = (name || email || "U").trim();
  const parts = source.split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
};

export const detectPlatformFromUrl = (rawUrl) => {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    if (
      host === "facebook.com" ||
      host.endsWith(".facebook.com") ||
      host === "fb.com" ||
      host.endsWith(".fb.com") ||
      host === "fb.watch"
    ) {
      return "facebook";
    }
    if (
      host === "t.me" ||
      host.endsWith(".t.me") ||
      host === "telegram.me" ||
      host.endsWith(".telegram.me")
    ) {
      return "telegram";
    }
    return "website";
  } catch {
    return "other";
  }
};

export const normalizeTagInput = (rawTag) =>
  String(rawTag || "")
    .trim()
    .toLowerCase()
    .replace(/^#+/, "");

export const extractHashtagsFromText = (text = "") => {
  if (!text || typeof text !== "string") return [];

  const withoutUrls = text.replace(/https?:\/\/\S+/gi, " ");
  const hashtagRegex = /(?:^|[\s(["'])#([\p{L}\p{M}\p{N}_]*\p{L}[\p{L}\p{M}\p{N}_-]*)/gu;
  const tags = [];
  const seen = new Set();
  let match;

  while ((match = hashtagRegex.exec(withoutUrls)) !== null) {
    const tag = match[1].toLowerCase();
    if (tag && !seen.has(tag)) {
      seen.add(tag);
      tags.push(tag);
    }
  }

  return tags;
};

