const dns = require("dns");
const net = require("net");
const path = require("path");

const FETCH_TIMEOUT_MS = 10000;
const MAX_HTML_BYTES = 4 * 1024 * 1024; // 4 MB cap for full page + inline JSON
const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB cap for archived images
const BOT_FALLBACK_HEADERS = {
    "User-Agent": "Mozilla/5.0 (compatible; MyKnowledgeHubBot/1.0)",
    Accept: "text/html,application/xhtml+xml"
};
const MAX_PREVIEW_DATAURL_BYTES = 2 * 1024 * 1024; // 2 MB cap for inline preview data URLs
const MAX_REDIRECTS = 5;

const BROWSER_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    "Sec-Fetch-Dest": "document",
    "Sec-Fetch-Mode": "navigate",
    "Sec-Fetch-Site": "none"
};

const PRIVATE_HOSTNAMES = new Set([
    "localhost",
    "localhost.localdomain",
    "ip6-localhost",
    "ip6-loopback"
]);

/**
 * Checks whether an IPv4 or IPv6 address belongs to a private, loopback,
 * link-local, or reserved range to prevent SSRF.
 */
const isPrivateOrReservedIp = (ip) => {
    if (!ip || typeof ip !== "string") {
        return true;
    }

    const normalized = ip.toLowerCase();

    if (net.isIPv4(normalized)) {
        const parts = normalized.split(".").map(Number);
        const [a, b] = parts;

        if (a === 0 || a === 10 || a === 127) return true;
        if (a === 169 && b === 254) return true;
        if (a === 172 && b >= 16 && b <= 31) return true;
        if (a === 192 && b === 168) return true;
        if (a === 100 && b >= 64 && b <= 127) return true;
        if (a >= 224) return true;

        return false;
    }

    if (net.isIPv6(normalized)) {
        if (normalized === "::" || normalized === "::1") return true;
        if (normalized.startsWith("::ffff:")) {
            return isPrivateOrReservedIp(normalized.slice(7));
        }
        if (normalized.startsWith("fe80:") || normalized.startsWith("fc") || normalized.startsWith("fd")) {
            return true;
        }
        return false;
    }

    return true;
};

/**
 * Detects the source platform from a URL hostname.
 */
const detectPlatform = (hostname) => {
    const host = (hostname || "").toLowerCase();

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
        host.endsWith(".telegram.me") ||
        host === "telegram.org" ||
        host.endsWith(".telegram.org")
    ) {
        return "telegram";
    }

    return "website";
};

const decodeHtmlEntities = (text, { preserveNewlines = false } = {}) => {
    if (!text) return "";

    const decoded = String(text)
        .replace(/&amp;/gi, "&")
        .replace(/&lt;/gi, "<")
        .replace(/&gt;/gi, ">")
        .replace(/&quot;/gi, '"')
        .replace(/&#39;|&apos;/gi, "'")
        .replace(/&nbsp;/gi, " ")
        .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
            const code = parseInt(hex, 16);
            return Number.isFinite(code) ? String.fromCodePoint(code) : "";
        })
        .replace(/&#(\d+);/g, (_m, dec) => {
            const code = parseInt(dec, 10);
            return Number.isFinite(code) ? String.fromCodePoint(code) : "";
        });

    if (preserveNewlines) {
        return decoded
            .replace(/\r\n?/g, "\n")
            .replace(/[ \t]+/g, " ")
            .replace(/[ \t]*\n[ \t]*/g, "\n")
            .replace(/\n{3,}/g, "\n\n")
            .trim();
    }

    return decoded.replace(/\s+/g, " ").trim();
};

const htmlToText = (fragment) => {
    if (!fragment) return "";

    const withLineBreaks = String(fragment)
        .replace(/<script[\s\S]*?<\/script>/gi, " ")
        .replace(/<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<\/(p|div|li|h[1-6]|blockquote)>/gi, "\n")
        .replace(/<[^>]+>/g, "");

    return decodeHtmlEntities(withLineBreaks, { preserveNewlines: true });
};

const parseTagAttributes = (tagHtml) => {
    const attrs = {};
    const attrRegex = /([a-zA-Z_:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
    let match;

    while ((match = attrRegex.exec(tagHtml)) !== null) {
        const key = match[1].toLowerCase();
        attrs[key] = match[2] ?? match[3] ?? match[4] ?? "";
    }

    return attrs;
};

const extractMetaContents = (html, attrName, attrValue) => {
    const targetKey = attrName.toLowerCase();
    const targetVal = attrValue.toLowerCase();
    const results = [];
    const metaTags = html.match(/<meta\b[^>]*>/gi) || [];

    for (const tag of metaTags) {
        const attrs = parseTagAttributes(tag);
        if ((attrs[targetKey] || "").toLowerCase() === targetVal && attrs.content) {
            const decoded = decodeHtmlEntities(attrs.content, { preserveNewlines: true });
            if (decoded) {
                results.push(decoded);
            }
        }
    }

    return results;
};

const extractMetaContent = (html, attrName, attrValue, options = {}) => {
    const values = extractMetaContents(html, attrName, attrValue);
    if (!values.length) return "";
    return options.preserveNewlines
        ? values[0]
        : values[0].replace(/\s+/g, " ").trim();
};

const extractHtmlTitle = (html) => {
    const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    return match && match[1] ? decodeHtmlEntities(match[1]) : "";
};

const isLikelyTruncatedText = (text) => {
    const trimmed = (text || "").trim();
    if (!trimmed) return false;
    return (
        trimmed.endsWith("...") ||
        trimmed.endsWith("…") ||
        /\b(see more|read more)\s*$/i.test(trimmed)
    );
};

const isIgnoredImageUrl = (rawUrl) => {
    if (!rawUrl || typeof rawUrl !== "string") return true;

    let parsed;
    try {
        parsed = new URL(rawUrl);
    } catch {
        return true;
    }

    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        return true;
    }

    const lower = parsed.toString().toLowerCase();
    if (
        lower.includes("rsrc.php") ||
        lower.includes("/images/fb_icon") ||
        lower.includes("emoji.php") ||
        lower.includes("/favicon") ||
        lower.includes("blank.gif") ||
        lower.includes("1x1") ||
        (parsed.hostname.toLowerCase().includes("fbcdn.net") &&
            (lower.includes("/t39.30808-1/") || lower.includes("/t1.30497-1/")))
    ) {
        return true;
    }

    return false;
};

const getImageDedupeKey = (cleanedUrl) => {
    try {
        const parsed = new URL(cleanedUrl);
        if (parsed.hostname.toLowerCase().includes("fbcdn.net")) {
            return `fbcdn:${parsed.pathname}`;
        }
    } catch {
        // Ignore
    }
    return cleanedUrl;
};

const addUniqueImageUrl = (list, seen, rawUrl) => {
    if (!rawUrl || typeof rawUrl !== "string") return;
    const cleaned = decodeHtmlEntities(rawUrl).replace(/\\u0025/g, "%");
    if (isIgnoredImageUrl(cleaned)) return;
    const dedupeKey = getImageDedupeKey(cleaned);
    if (seen.has(dedupeKey)) return;
    seen.add(dedupeKey);
    list.push(cleaned);
};

const unescapeJsonStringLiteral = (escaped) => {
    try {
        return JSON.parse(`"${escaped}"`);
    } catch {
        return "";
    }
};

const collectImagesFromSubtree = (node, images, depth = 0) => {
    if (!node || typeof node !== "object" || depth > 20) return;

    if (Array.isArray(node)) {
        for (const item of node) {
            collectImagesFromSubtree(item, images, depth + 1);
        }
        return;
    }

    if (typeof node.full_picture === "string") {
        images.push(node.full_picture);
    }

    for (const key of ["viewer_image", "large_image", "photo_image"]) {
        if (node[key] && typeof node[key].uri === "string") {
            images.push(node[key].uri);
        }
    }

    if (
        node.media &&
        typeof node.media === "object" &&
        node.media.image &&
        typeof node.media.image.uri === "string"
    ) {
        images.push(node.media.image.uri);
    }

    if (node.comet_photo_attachment_renderer?.attachment?.media?.image?.uri) {
        images.push(node.comet_photo_attachment_renderer.attachment.media.image.uri);
    }

    for (const [key, value] of Object.entries(node)) {
        if (
            key === "profile_picture" ||
            key === "actor_photo" ||
            key === "profile_pic" ||
            key === "feedback" ||
            key === "comments"
        ) {
            continue;
        }
        if (value && typeof value === "object") {
            collectImagesFromSubtree(value, images, depth + 1);
        }
    }
};

const walkFacebookJson = (node, state, depth = 0) => {
    if (!node || typeof node !== "object" || depth > 35) return;

    if (Array.isArray(node)) {
        for (const item of node) {
            walkFacebookJson(item, state, depth + 1);
        }
        return;
    }

    // Collect post message text and scope attachment images to the same story node
    const storyText =
        typeof node.message?.text === "string"
            ? node.message.text.trim()
            : typeof node.comet_sections?.content?.story?.message?.text === "string"
                ? node.comet_sections.content.story.message.text.trim()
                : "";

    if (storyText) {
        const storyImages = [];
        if (node.attachments) {
            collectImagesFromSubtree(node.attachments, storyImages);
        }
        if (node.attachment) {
            collectImagesFromSubtree(node.attachment, storyImages);
        }
        if (node.comet_sections?.content?.story?.attachments) {
            collectImagesFromSubtree(node.comet_sections.content.story.attachments, storyImages);
        }
        if (node.comet_sections?.content?.story?.attachment) {
            collectImagesFromSubtree(node.comet_sections.content.story.attachment, storyImages);
        }
        if (typeof node.full_picture === "string") {
            storyImages.push(node.full_picture);
        }

        state.stories.push({
            text: storyText,
            images: storyImages
        });
    }

    for (const [key, value] of Object.entries(node)) {
        if (
            key === "profile_picture" ||
            key === "actor_photo" ||
            key === "profile_pic" ||
            key === "feedback" ||
            key === "comments"
        ) {
            continue;
        }
        if (value && typeof value === "object") {
            walkFacebookJson(value, state, depth + 1);
        }
    }
};

const extractFacebookEmbeddedData = (html) => {
    const stories = [];
    const fallbackImages = [];
    const seenFallbackImages = new Set();

    // 1. Parse <script type="application/json"> Relay/Comet payloads
    const jsonScriptRegex = /<script\b[^>]*type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/gi;
    let scriptMatch;
    while ((scriptMatch = jsonScriptRegex.exec(html)) !== null) {
        const rawJson = scriptMatch[1]?.trim();
        if (!rawJson || (!rawJson.includes("message") && !rawJson.includes("photo_image") && !rawJson.includes("full_picture"))) {
            continue;
        }
        try {
            const parsed = JSON.parse(rawJson);
            const state = { stories: [] };
            walkFacebookJson(parsed, state);
            stories.push(...state.stories);
        } catch {
            // Ignore malformed or partial JSON scripts
        }
    }

    // 2. Regex fallback for inline JS-wrapped JSON payloads (e.g. requireLazy / bigPipe)
    const msgRegex = /"message"\s*:\s*\{[^}]*?"text"\s*:\s*"((?:[^"\\]|\\.)+)"/g;
    let msgMatch;
    while ((msgMatch = msgRegex.exec(html)) !== null) {
        const decoded = unescapeJsonStringLiteral(msgMatch[1]).trim();
        if (decoded) {
            stories.push({ text: decoded, images: [] });
        }
    }

    // 3. Embedded post plugin / mbasic HTML containers
    const userContentMatch = html.match(/<div\b[^>]*class=["'][^"']*userContent[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
    if (userContentMatch && userContentMatch[1]) {
        const extracted = htmlToText(userContentMatch[1]);
        if (extracted) {
            stories.push({ text: extracted, images: [] });
        }
    }

    const storyContainerMatch = html.match(/<div\b[^>]*class=["'][^"']*story_body_container[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
    if (storyContainerMatch && storyContainerMatch[1]) {
        const extracted = htmlToText(storyContainerMatch[1]);
        if (extracted) {
            stories.push({ text: extracted, images: [] });
        }
    }

    // Extract scontent <img> tags only from lightweight plugin/mbasic HTML (not Comet desktop feed)
    if (!html.includes('type="application/json"')) {
        const imgTagRegex = /<img\b[^>]*>/gi;
        let imgTagMatch;
        while ((imgTagMatch = imgTagRegex.exec(html)) !== null) {
            const attrs = parseTagAttributes(imgTagMatch[0]);
            const src = attrs.src || "";
            if (
                src.includes("scontent") &&
                !/(_s\d+x\d+|p\d+x\d+|s\d+x\d+)/i.test(src)
            ) {
                addUniqueImageUrl(fallbackImages, seenFallbackImages, src);
            }
        }
    }

    // Prefer the story with the longest non-truncated text (and images attached to that story)
    const validStories = stories.filter((s) => s.text && s.text.trim());
    validStories.sort((a, b) => {
        const aTrunc = isLikelyTruncatedText(a.text) ? 1 : 0;
        const bTrunc = isLikelyTruncatedText(b.text) ? 1 : 0;
        if (aTrunc !== bTrunc) return aTrunc - bTrunc;
        const aHasImg = a.images.length > 0 ? 0 : 1;
        const bHasImg = b.images.length > 0 ? 0 : 1;
        if (b.text.length !== a.text.length) return b.text.length - a.text.length;
        return aHasImg - bHasImg;
    });

    const bestStory = validStories[0];
    const imageUrls = [];
    const seenImages = new Set();

    if (bestStory) {
        // Also merge images from any duplicate story node with the same text
        for (const s of validStories) {
            if (s.text === bestStory.text) {
                for (const img of s.images) {
                    addUniqueImageUrl(imageUrls, seenImages, img);
                }
            }
        }
    }

    for (const img of fallbackImages) {
        addUniqueImageUrl(imageUrls, seenImages, img);
    }

    return {
        text: bestStory?.text || "",
        images: imageUrls
    };
};

const extractTelegramEmbeddedData = (html) => {
    const msgMatch = html.match(/<div\b[^>]*class=["'][^"']*tgme_widget_message_text[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
    const text = msgMatch && msgMatch[1] ? htmlToText(msgMatch[1]) : "";

    const imageUrls = [];
    const seenImages = new Set();
    const photoRegex = /tgme_widget_message_photo_wrap[^>]*style=["'][^"']*background-image:\s*url\(['"]?([^'")]+)['"]?\)/gi;
    let photoMatch;
    while ((photoMatch = photoRegex.exec(html)) !== null) {
        addUniqueImageUrl(imageUrls, seenImages, photoMatch[1]);
    }

    return { text, images: imageUrls };
};

const extractJsonLdData = (html) => {
    const ldRegex = /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
    let match;
    let bestTitle = "";
    let bestBody = "";
    const images = [];
    const seenImages = new Set();

    const collectFromLd = (item) => {
        if (!item || typeof item !== "object") return;
        if (Array.isArray(item)) {
            item.forEach(collectFromLd);
            return;
        }
        if (typeof item.headline === "string" && item.headline.trim().length > bestTitle.length) {
            bestTitle = item.headline.trim();
        }
        const body = typeof item.articleBody === "string"
            ? item.articleBody.trim()
            : typeof item.description === "string"
                ? item.description.trim()
                : "";
        if (body.length > bestBody.length) {
            bestBody = body;
        }
        if (typeof item.image === "string") {
            addUniqueImageUrl(images, seenImages, item.image);
        } else if (Array.isArray(item.image)) {
            for (const entry of item.image) {
                if (typeof entry === "string") addUniqueImageUrl(images, seenImages, entry);
                else if (entry?.url) addUniqueImageUrl(images, seenImages, entry.url);
            }
        } else if (item.image?.url) {
            addUniqueImageUrl(images, seenImages, item.image.url);
        }
    };

    while ((match = ldRegex.exec(html)) !== null) {
        try {
            collectFromLd(JSON.parse(match[1].trim()));
        } catch {
            // Ignore invalid JSON-LD
        }
    }

    return { title: bestTitle, body: bestBody, images };
};

const extractBalancedElementInnerHtml = (html, tagName, openTagStartIndex) => {
    const startTagEnd = html.indexOf(">", openTagStartIndex);
    if (startTagEnd === -1) return "";

    const tagRegex = new RegExp(`<(\\/)?${tagName}\\b[^>]*>`, "gi");
    tagRegex.lastIndex = startTagEnd + 1;
    let depth = 1;
    let match;

    while ((match = tagRegex.exec(html)) !== null) {
        const isClosing = Boolean(match[1]);
        const isSelfClosing = match[0].endsWith("/>");
        if (isClosing) {
            depth -= 1;
            if (depth === 0) {
                return html.slice(startTagEnd + 1, match.index);
            }
        } else if (!isSelfClosing) {
            depth += 1;
        }
    }

    return html.slice(startTagEnd + 1);
};

const findArticleContainerHtml = (html) => {
    const classContainerRegex = /<(div|section|article)\b[^>]*(?:class|id)=["'][^"']*\b(?:post-body|entry-content|post-content|article-body|article-content|gh-content|story-body|blog-post-content|prose)\b[^"']*["'][^>]*>/gi;
    let bestCandidate = "";
    let match;

    while ((match = classContainerRegex.exec(html)) !== null) {
        const inner = extractBalancedElementInnerHtml(html, match[1], match.index);
        if (inner.length > bestCandidate.length) {
            bestCandidate = inner;
        }
    }

    if (bestCandidate && /<p\b/i.test(bestCandidate)) {
        return bestCandidate;
    }

    const articleMatch = html.match(/<article\b[^>]*>/i);
    if (articleMatch) {
        const inner = extractBalancedElementInnerHtml(html, "article", articleMatch.index);
        if (inner && /<p\b/i.test(inner)) {
            return inner;
        }
    }

    const mainMatch = html.match(/<main\b[^>]*>/i);
    if (mainMatch) {
        const inner = extractBalancedElementInnerHtml(html, "main", mainMatch.index);
        if (inner) {
            return inner;
        }
    }

    return bestCandidate || "";
};

const extractArticleData = (html, baseUrl = "") => {
    let containerHtml = findArticleContainerHtml(html);
    if (!containerHtml) {
        return { text: "", images: [] };
    }

    // Strip navigation, related posts, comments, forms, and scripts from article body
    containerHtml = containerHtml
        .replace(/<(script|style|noscript|nav|aside|header|footer|form)\b[\s\S]*?<\/\1>/gi, " ")
        .split(/<(?:div|section)\b[^>]*(?:class|id)=["'][^"']*\b(?:related-posts|related_posts|comments|comment-list|share-buttons)\b/i)[0];

    const blocks = [];
    const seenBlocks = new Set();
    const images = [];
    const seenImages = new Set();

    const pushImageToken = (imgTagHtml) => {
        const attrs = parseTagAttributes(imgTagHtml);
        let candidate = attrs.src || attrs["data-src"] || "";
        if (!candidate) return;
        if (baseUrl && !/^https?:\/\//i.test(candidate)) {
            try {
                candidate = new URL(candidate, baseUrl).toString();
            } catch {
                return;
            }
        }
        const beforeLen = images.length;
        addUniqueImageUrl(images, seenImages, candidate);
        if (images.length > beforeLen) {
            blocks.push(`[[image:${images.length}]]`);
        }
    };

    const pushTextBlock = (rawFragment, minLen) => {
        const text = htmlToText(rawFragment);
        if (text && text.length >= minLen && !seenBlocks.has(text)) {
            seenBlocks.add(text);
            blocks.push(text);
        }
    };

    const tokenRegex = /<(p|h2|h3|h4|li|blockquote)\b[^>]*>([\s\S]*?)<\/\1>|<img\b[^>]*>/gi;
    let tokenMatch;

    while ((tokenMatch = tokenRegex.exec(containerHtml)) !== null) {
        if (!tokenMatch[1]) {
            pushImageToken(tokenMatch[0]);
            continue;
        }

        const tag = tokenMatch[1].toLowerCase();
        const inner = tokenMatch[2];
        const minLen = tag.startsWith("h") ? 3 : 20;

        if (/<img\b/i.test(inner)) {
            const parts = inner.split(/(<img\b[^>]*>)/gi);
            for (const part of parts) {
                if (/^<img\b/i.test(part)) {
                    pushImageToken(part);
                } else {
                    pushTextBlock(part, minLen);
                }
            }
        } else {
            pushTextBlock(inner, minLen);
        }
    }

    return {
        text: blocks.join("\n\n").trim(),
        images
    };
};

const parseHtmlPreview = (html, { platform = "website", baseUrl = "" } = {}) => {
    const ogTitle = extractMetaContent(html, "property", "og:title");
    const twitterTitle = extractMetaContent(html, "name", "twitter:title");
    const htmlTitle = extractHtmlTitle(html);

    const ogDesc = extractMetaContent(html, "property", "og:description", { preserveNewlines: true });
    const twitterDesc = extractMetaContent(html, "name", "twitter:description", { preserveNewlines: true });
    const metaDesc = extractMetaContent(html, "name", "description", { preserveNewlines: true });

    const metaImageCandidates = [
        ...extractMetaContents(html, "property", "og:image:secure_url"),
        ...extractMetaContents(html, "property", "og:image"),
        ...extractMetaContents(html, "property", "og:image:url"),
        ...extractMetaContents(html, "name", "twitter:image"),
        ...extractMetaContents(html, "name", "twitter:image:src")
    ];

    const images = [];
    const seenImages = new Set();

    let title = ogTitle || twitterTitle || htmlTitle || "";
    let content = ogDesc || twitterDesc || metaDesc || "";

    if (platform === "facebook") {
        // Put OpenGraph / Twitter image candidates first so higher-res og:image (e.g. p600x600)
        // wins deduplication against smaller thumbnail variants (e.g. p180x540),
        // then append any additional story-scoped images from embedded JSON.
        for (const img of metaImageCandidates) {
            addUniqueImageUrl(images, seenImages, img);
        }
        const fbData = extractFacebookEmbeddedData(html);
        for (const img of fbData.images) {
            addUniqueImageUrl(images, seenImages, img);
        }
        if (
            fbData.text &&
            (
                !content ||
                (isLikelyTruncatedText(content) && !isLikelyTruncatedText(fbData.text)) ||
                fbData.text.length > content.length
            )
        ) {
            content = fbData.text;
        }
    } else if (platform === "telegram") {
        const tgData = extractTelegramEmbeddedData(html);
        for (const img of tgData.images) {
            addUniqueImageUrl(images, seenImages, img);
        }
        if (tgData.text && (!content || tgData.text.length >= content.length)) {
            content = tgData.text;
        }
    } else {
        const ldData = extractJsonLdData(html);
        if (!title && ldData.title) {
            title = ldData.title;
        }
        if (ldData.body && (!content || ldData.body.length > content.length)) {
            content = ldData.body;
        }

        const articleData = extractArticleData(html, baseUrl);
        if (articleData.text && articleData.text.length > content.length) {
            content = articleData.text;
        }

        // Preserve exact 1-based inline marker mapping ([[image:1]], [[image:2]], ...)
        for (const img of articleData.images) {
            addUniqueImageUrl(images, seenImages, img);
        }
        for (const img of metaImageCandidates) {
            addUniqueImageUrl(images, seenImages, img);
        }
        for (const img of ldData.images) {
            addUniqueImageUrl(images, seenImages, img);
        }

        // If no inline images existed inside the article body but a featured og:image exists,
        // place [[image:1]] at the top so the featured image stays positioned at the top.
        if (articleData.images.length === 0 && images.length > 0 && content) {
            content = `[[image:1]]\n\n${content}`;
        }
    }

    for (const img of metaImageCandidates) {
        addUniqueImageUrl(images, seenImages, img);
    }

    return {
        title,
        content,
        images
    };
};

const validatePublicHttpUrl = async (rawUrl) => {
    let parsed;
    try {
        parsed = new URL(rawUrl);
    } catch {
        throw new Error("Please enter a valid HTTP or HTTPS URL");
    }

    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new Error("Only HTTP and HTTPS URLs are supported");
    }

    const hostname = parsed.hostname.toLowerCase();
    if (PRIVATE_HOSTNAMES.has(hostname) || hostname.endsWith(".local")) {
        throw new Error("Local or private network URLs are not allowed");
    }

    if (net.isIP(hostname) && isPrivateOrReservedIp(hostname)) {
        throw new Error("Private or reserved IP addresses are not allowed");
    }

    if (!net.isIP(hostname)) {
        const records = await dns.promises.lookup(hostname, { all: true });
        if (!records.length || records.some((record) => isPrivateOrReservedIp(record.address))) {
            throw new Error("Target host resolves to a restricted network address");
        }
    }

    return parsed;
};

const readLimitedBytes = async (response, maxBytes) => {
    if (!response.body) {
        return Buffer.alloc(0);
    }

    const reader = response.body.getReader();
    const chunks = [];
    let totalBytes = 0;

    while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
            const overflow = totalBytes - maxBytes;
            const keepLength = value.byteLength - overflow;
            if (keepLength > 0) {
                chunks.push(Buffer.from(value.subarray(0, keepLength)));
            }
            await reader.cancel();
            break;
        }

        chunks.push(Buffer.from(value));
    }

    return Buffer.concat(chunks);
};

const readLimitedText = async (response) => {
    const buffer = await readLimitedBytes(response, MAX_HTML_BYTES);
    return buffer.toString("utf-8");
};

const fetchWithSafeRedirects = async (initialUrl, signal, customHeaders = {}, { replaceHeaders = false } = {}) => {
    let currentUrl = initialUrl;
    const headers = replaceHeaders
        ? customHeaders
        : {
            ...BROWSER_HEADERS,
            ...customHeaders
        };

    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
        const response = await fetch(currentUrl, {
            method: "GET",
            redirect: "manual",
            signal,
            headers
        });

        if (response.status >= 300 && response.status < 400) {
            const location = response.headers.get("location");
            if (!location) {
                return { response, finalUrl: currentUrl };
            }
            const nextUrl = new URL(location, currentUrl).toString();
            const validatedNext = await validatePublicHttpUrl(nextUrl);
            currentUrl = validatedNext.toString();
            continue;
        }

        return { response, finalUrl: currentUrl };
    }

    throw new Error("Too many redirects");
};

const isFacebookLoginBoilerplate = (text = "") =>
    /log in to facebook to start sharing|you must log in to continue|log in or sign up to view|see more of .* on facebook/i.test(text);

const isFacebookLoginGate = ({ title, content, finalUrl }) => {
    if (finalUrl && /facebook\.com\/login/i.test(finalUrl)) {
        return true;
    }
    if (isFacebookLoginBoilerplate(content)) {
        return true;
    }
    return !content && /^(facebook|log in|sign up|create new account)\b/i.test((title || "").trim());
};

const buildFacebookFallbackUrls = (normalizedUrl) => {
    const urls = [];
    try {
        const parsed = new URL(normalizedUrl);
        const host = parsed.hostname.toLowerCase();

        if (!parsed.pathname.startsWith("/plugins/")) {
            urls.push(
                `https://www.facebook.com/plugins/post.php?href=${encodeURIComponent(normalizedUrl)}&show_text=true&width=500`
            );
        }

        if (host !== "mbasic.facebook.com") {
            const mbasicUrl = new URL(normalizedUrl);
            mbasicUrl.hostname = "mbasic.facebook.com";
            urls.push(mbasicUrl.toString());
        }
    } catch {
        // Ignore invalid URL
    }
    return urls;
};

const buildTelegramEmbedUrl = (normalizedUrl) => {
    try {
        const parsed = new URL(normalizedUrl);
        if (parsed.pathname && parsed.pathname !== "/" && !parsed.searchParams.has("embed")) {
            parsed.searchParams.set("embed", "1");
            return parsed.toString();
        }
    } catch {
        // Ignore
    }
    return null;
};

const guessImageFileName = (rawUrl, mimeType) => {
    const extMap = {
        "image/jpeg": ".jpg",
        "image/jpg": ".jpg",
        "image/png": ".png",
        "image/webp": ".webp",
        "image/gif": ".gif"
    };
    const ext = extMap[mimeType] || ".jpg";

    try {
        const parsed = new URL(rawUrl);
        const base = path.basename(parsed.pathname);
        if (base && /\.(jpe?g|png|webp|gif)$/i.test(base)) {
            return base.slice(0, 80);
        }
    } catch {
        // Ignore
    }

    return `post-image${ext}`;
};

const fetchImageAsset = async (rawUrl) => {
    const validated = await validatePublicHttpUrl(rawUrl);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
        const { response } = await fetchWithSafeRedirects(
            validated.toString(),
            controller.signal,
            { Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8" }
        );

        if (!response.ok) {
            throw new Error(`Image request failed with HTTP ${response.status}`);
        }

        const rawType = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
        if (!rawType.startsWith("image/")) {
            throw new Error("Remote URL did not return an image");
        }

        const buffer = await readLimitedBytes(response, MAX_IMAGE_BYTES);
        if (!buffer.length) {
            throw new Error("Image response was empty");
        }

        return {
            url: validated.toString(),
            buffer,
            mimeType: rawType,
            fileName: guessImageFileName(validated.toString(), rawType)
        };
    } finally {
        clearTimeout(timeoutId);
    }
};

const hydratePreviewImages = async (imageUrls = []) => {
    const limited = imageUrls.slice(0, 6);
    const hydrated = await Promise.all(
        limited.map(async (url, idx) => {
            const markerId = String(idx + 1);
            try {
                const asset = await fetchImageAsset(url);
                const dataUrl =
                    asset.buffer.length <= MAX_PREVIEW_DATAURL_BYTES
                        ? `data:${asset.mimeType};base64,${asset.buffer.toString("base64")}`
                        : "";
                return {
                    markerId,
                    url,
                    dataUrl,
                    mimeType: asset.mimeType,
                    fileName: asset.fileName
                };
            } catch {
                return {
                    markerId,
                    url,
                    dataUrl: "",
                    mimeType: "",
                    fileName: guessImageFileName(url, "image/jpeg")
                };
            }
        })
    );

    return hydrated;
};

const extractHashtagsFromText = (text = "") => {
    if (!text || typeof text !== "string") return [];

    // Strip URLs so URL fragments (#section) are not treated as hashtags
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

/**
 * Validates a source URL and performs best-effort public metadata extraction.
 * Never throws on blocked/private remote pages; returns extracted=false for manual entry.
 */
const extractUrlPreview = async (rawUrl) => {
    const parsedUrl = await validatePublicHttpUrl(rawUrl);
    const normalizedUrl = parsedUrl.toString();
    const platform = detectPlatform(parsedUrl.hostname);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
        let { response, finalUrl } = await fetchWithSafeRedirects(
            normalizedUrl,
            controller.signal
        );

        // If desktop headers triggered a Facebook login redirect/gate or 400/403, retry once with app bot headers
        const isInitialFbLogin =
            platform === "facebook" && /facebook\.com\/login/i.test(finalUrl || "");

        if (platform === "facebook" && (!response.ok || isInitialFbLogin)) {
            try {
                const retryResult = await fetchWithSafeRedirects(
                    normalizedUrl,
                    controller.signal,
                    BOT_FALLBACK_HEADERS,
                    { replaceHeaders: true }
                );
                if (retryResult.response.ok && !/facebook\.com\/login/i.test(retryResult.finalUrl || "")) {
                    response = retryResult.response;
                    finalUrl = retryResult.finalUrl;
                }
            } catch {
                // Keep original response
            }
        }

        if (!response.ok) {
            return {
                url: normalizedUrl,
                platform,
                extracted: false,
                truncated: false,
                title: "",
                content: "",
                tags: [],
                imageUrl: "",
                images: [],
                extractionMessage: `Remote site returned HTTP ${response.status}. You can enter or edit the post details manually.`
            };
        }

        const contentType = response.headers.get("content-type") || "";
        if (!contentType.toLowerCase().includes("text/html")) {
            return {
                url: normalizedUrl,
                platform,
                extracted: false,
                truncated: false,
                title: "",
                content: "",
                tags: [],
                imageUrl: "",
                images: [],
                extractionMessage: "This link is not an HTML page. Please enter the title and content manually."
            };
        }

        const html = await readLimitedText(response);
        let { title, content, images: imageUrls } = parseHtmlPreview(html, {
            platform,
            baseUrl: finalUrl || normalizedUrl
        });

        const loginGate =
            platform === "facebook" &&
            isFacebookLoginGate({ title, content, finalUrl });

        if (loginGate) {
            title = "";
            if (isFacebookLoginBoilerplate(content)) {
                content = "";
            }
        }

        // For Facebook posts whose primary HTML only yielded truncated/missing content,
        // try lightweight public fallback views (embedded post plugin & mbasic HTML).
        if (
            platform === "facebook" &&
            (!content || isLikelyTruncatedText(content) || imageUrls.length === 0)
        ) {
            const seenImages = new Set(imageUrls.map(getImageDedupeKey));
            for (const fallbackUrl of buildFacebookFallbackUrls(finalUrl || normalizedUrl)) {
                try {
                    const validatedFallback = await validatePublicHttpUrl(fallbackUrl);
                    const { response: fbResp, finalUrl: fbFinalUrl } = await fetchWithSafeRedirects(
                        validatedFallback.toString(),
                        controller.signal
                    );

                    if (!fbResp.ok || /facebook\.com\/login/i.test(fbFinalUrl || "")) {
                        continue;
                    }

                    const fbType = (fbResp.headers.get("content-type") || "").toLowerCase();
                    if (!fbType.includes("text/html")) {
                        continue;
                    }

                    const fbHtml = await readLimitedText(fbResp);
                    const fbParsed = parseHtmlPreview(fbHtml, { platform: "facebook" });

                    if (
                        isFacebookLoginGate({
                            title: fbParsed.title,
                            content: fbParsed.content,
                            finalUrl: fbFinalUrl
                        })
                    ) {
                        continue;
                    }

                    for (const img of fbParsed.images) {
                        addUniqueImageUrl(imageUrls, seenImages, img);
                    }

                    if (
                        fbParsed.content &&
                        (
                            !content ||
                            (isLikelyTruncatedText(content) && !isLikelyTruncatedText(fbParsed.content)) ||
                            fbParsed.content.length > content.length
                        )
                    ) {
                        content = fbParsed.content;
                    }

                    if (!title && fbParsed.title && !/log in|sign up/i.test(fbParsed.title)) {
                        title = fbParsed.title;
                    }

                    if (content && !isLikelyTruncatedText(content) && imageUrls.length > 0) {
                        break;
                    }
                } catch {
                    // Ignore fallback failures and preserve whatever we already extracted
                }
            }
        }

        // For Telegram posts, also check the ?embed=1 page for full post text & images
        if (platform === "telegram") {
            const embedUrl = buildTelegramEmbedUrl(finalUrl || normalizedUrl);
            if (embedUrl) {
                try {
                    const validatedEmbed = await validatePublicHttpUrl(embedUrl);
                    const { response: tgResp } = await fetchWithSafeRedirects(
                        validatedEmbed.toString(),
                        controller.signal
                    );
                    if (tgResp.ok) {
                        const tgHtml = await readLimitedText(tgResp);
                        const tgParsed = parseHtmlPreview(tgHtml, { platform: "telegram" });
                        const seenImages = new Set(imageUrls);
                        for (const img of tgParsed.images) {
                            addUniqueImageUrl(imageUrls, seenImages, img);
                        }
                        if (tgParsed.content && tgParsed.content.length >= content.length) {
                            content = tgParsed.content;
                        }
                    }
                } catch {
                    // Ignore
                }
            }
        }

        const images = await hydratePreviewImages(imageUrls);

        if (!title && !content && images.length === 0) {
            return {
                url: normalizedUrl,
                platform,
                extracted: false,
                truncated: false,
                title: "",
                content: "",
                tags: [],
                imageUrl: "",
                images: [],
                extractionMessage:
                    platform === "facebook"
                        ? "Facebook restricted automatic preview for this post. Paste the post content and attach any image manually below."
                        : "Could not extract post text automatically. Please enter the details manually below."
            };
        }

        const truncated = isLikelyTruncatedText(content);
        const hasUsefulData = Boolean(content || images.length > 0);
        let extractionMessage = "Preview extracted. Review and edit the fields before archiving.";
        if (truncated && platform === "facebook") {
            extractionMessage =
                "Facebook only exposed a shortened preview snippet without login. Please paste the remaining post text below before archiving.";
        } else if (truncated) {
            extractionMessage =
                "Only a shortened preview snippet was available from this link. Review or paste the full text below.";
        } else if (!hasUsefulData) {
            extractionMessage =
                platform === "facebook"
                    ? "Facebook restricted automatic preview for this post. Paste the post content and attach any image manually below."
                    : "Could not extract post text automatically. Please enter the details manually below.";
        }

        return {
            url: normalizedUrl,
            platform,
            extracted: hasUsefulData && !truncated,
            truncated,
            title,
            content,
            tags: extractHashtagsFromText(content),
            imageUrl: images[0]?.url || "",
            images,
            extractionMessage
        };
    } catch (error) {
        const reason = error.name === "AbortError"
            ? "Request timed out while contacting the source URL."
            : "Automatic extraction was blocked or unavailable for this URL.";

        return {
            url: normalizedUrl,
            platform,
            extracted: false,
            truncated: false,
            title: "",
            content: "",
            imageUrl: "",
            images: [],
            extractionMessage: `${reason} You can enter the post content manually below.`
        };
    } finally {
        clearTimeout(timeoutId);
    }
};

module.exports = {
    extractUrlPreview,
    extractHashtagsFromText,
    fetchImageAsset,
    validatePublicHttpUrl,
    detectPlatform,
    isPrivateOrReservedIp,
    parseHtmlPreview,
    extractFacebookEmbeddedData
};
