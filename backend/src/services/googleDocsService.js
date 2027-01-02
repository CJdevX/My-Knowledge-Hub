const { Readable } = require("stream");
const { google } = require("googleapis");

const {
    createGoogleClient
} = require("./googleAuthService");
const {
    ensureKnowledgeHubFoldersWithAuth,
    moveFileToFolder
} = require("./googleDriveService");

const DOCS_SUPPORTED_IMAGE_TYPES = new Set([
    "image/jpeg",
    "image/jpg",
    "image/png",
    "image/gif"
]);

const IMAGE_MARKER_REGEX = /\[\[image:([a-zA-Z0-9_-]+)\]\]/g;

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

const buildDocumentSegments = (content, images = [], sourceUrl = "") => {
    const segments = [];
    const usedImageIndices = new Set();
    let lastIndex = 0;
    let match;

    IMAGE_MARKER_REGEX.lastIndex = 0;
    while ((match = IMAGE_MARKER_REGEX.exec(content)) !== null) {
        const rawText = content.slice(lastIndex, match.index).replace(/^\n+|\n+$/g, "");
        if (rawText.trim()) {
            segments.push({ type: "text", text: rawText });
        }

        const imgIndex = resolveImageForMarker(match[1], images);
        if (imgIndex !== -1) {
            usedImageIndices.add(imgIndex);
            segments.push({ type: "image", image: images[imgIndex], index: imgIndex });
        }

        lastIndex = match.index + match[0].length;
    }

    const trailingText = content.slice(lastIndex).replace(/^\n+|\n+$/g, "");
    if (trailingText.trim()) {
        segments.push({ type: "text", text: trailingText });
    }

    // Any image without an explicit [[image:...]] marker goes after the main post content
    for (let idx = 0; idx < images.length; idx += 1) {
        if (!usedImageIndices.has(idx)) {
            segments.push({ type: "image", image: images[idx], index: idx });
        }
    }

    if (sourceUrl) {
        segments.push({ type: "text", text: `Source: ${sourceUrl}` });
    }

    return segments;
};

const getDocumentInsertIndex = async ({ docs, documentId }) => {
    const docRes = await docs.documents.get({ documentId });
    const bodyElements = docRes.data?.body?.content || [];
    const lastEnd = bodyElements[bodyElements.length - 1]?.endIndex || 2;
    return Math.max(1, lastEnd - 1);
};

const insertTextAtEnd = async ({ docs, documentId, text, addSeparator }) => {
    const insertIndex = await getDocumentInsertIndex({ docs, documentId });
    const finalText = addSeparator ? `\n\n${text}` : text;

    await docs.documents.batchUpdate({
        documentId,
        requestBody: {
            requests: [
                {
                    insertText: {
                        location: { index: insertIndex },
                        text: finalText
                    }
                }
            ]
        }
    });
};

const insertInlineImageAtEnd = async ({ docs, documentId, uri, addSeparator }) => {
    const insertIndex = await getDocumentInsertIndex({ docs, documentId });
    const requests = [];

    if (addSeparator) {
        requests.push({
            insertText: {
                location: { index: insertIndex },
                text: "\n\n"
            }
        });
    }

    requests.push({
        insertInlineImage: {
            uri,
            location: { index: addSeparator ? insertIndex + 2 : insertIndex },
            objectSize: {
                width: { magnitude: 450, unit: "PT" }
            }
        }
    });

    await docs.documents.batchUpdate({
        documentId,
        requestBody: { requests }
    });
};

const embedSingleImageAtEnd = async ({ auth, docs, documentId, img, index, addSeparator }) => {
    const mimeType = (img.mimeType || "").toLowerCase();
    const canTryDirectUrl =
        Boolean(img.url) &&
        !/\.(webp|avif|svg)(\?|#|$)/i.test(img.url) &&
        (!mimeType || DOCS_SUPPORTED_IMAGE_TYPES.has(mimeType));

    if (canTryDirectUrl) {
        try {
            await insertInlineImageAtEnd({ docs, documentId, uri: img.url, addSeparator });
            return true;
        } catch (directError) {
            console.warn(
                `Direct inline image URL embed failed, falling back to temporary Drive staging: ${directError.message}`
            );
        }
    }

    if (!Buffer.isBuffer(img.buffer) || !img.buffer.length || !DOCS_SUPPORTED_IMAGE_TYPES.has(mimeType)) {
        return false;
    }

    const drive = google.drive({ version: "v3", auth });
    let tempFileId = null;

    try {
        const uploaded = await drive.files.create({
            requestBody: {
                name: img.fileName || `temp-embed-${index + 1}.jpg`,
                mimeType
            },
            media: {
                mimeType,
                body: Readable.from(img.buffer)
            },
            fields: "id, webContentLink"
        });

        tempFileId = uploaded.data?.id || null;
        if (!tempFileId) {
            return false;
        }

        await drive.permissions.create({
            fileId: tempFileId,
            requestBody: {
                role: "reader",
                type: "anyone"
            }
        });

        const embedUri =
            uploaded.data.webContentLink ||
            `https://drive.google.com/uc?export=view&id=${tempFileId}`;

        await insertInlineImageAtEnd({ docs, documentId, uri: embedUri, addSeparator });
        return true;
    } catch (embedError) {
        console.warn("Failed to embed image into Google Doc:", embedError.message);
        return false;
    } finally {
        if (tempFileId) {
            await drive.files.delete({ fileId: tempFileId }).catch((delErr) => {
                console.warn(`Failed to clean up temporary Drive image ${tempFileId}:`, delErr.message);
            });
        }
    }
};

const deleteGoogleDocumentWithAuth = async ({ auth, documentId }) => {
    if (!documentId) {
        return;
    }

    const drive = google.drive({
        version: "v3",
        auth
    });

    try {
        await drive.files.delete({
            fileId: documentId
        });
    } catch (error) {
        const status = error?.code || error?.response?.status;
        if (status === 404) {
            return;
        }
        throw error;
    }
};

const deleteGoogleDocument = async ({ documentId, userId, accountId = null }) => {
    if (!documentId) {
        return;
    }

    const { auth } = await createGoogleClient({ userId, accountId });
    await deleteGoogleDocumentWithAuth({ auth, documentId });
};

const createGoogleDocument = async ({
    title,
    content,
    sourceUrl = "",
    sourceType = "other",
    tags = [],
    postId = "",
    images = [],
    userId,
    accountId = null
}) => {

    if (!title || !title.trim()) {
        throw new Error("Document title is required");
    }

    if (typeof content !== "string" || !content.trim()) {
        throw new Error("Document content is required");
    }

    // Get authenticated Google client and ensure KnowledgeHub/Posts folder exists
    const { auth, account } =
        await createGoogleClient({ userId, accountId });

    const folders = await ensureKnowledgeHubFoldersWithAuth({
        auth,
        userId,
        accountId: account._id
    });

    // Initialize Google Docs API
    const docs = google.docs({
        version: "v1",
        auth
    });
    const drive = google.drive({
        version: "v3",
        auth
    });

    // Create a blank Google Document
    const createResponse = await docs.documents.create({
        requestBody: {
            title: title.trim()
        }
    });

    const documentId = createResponse.data.documentId;

    if (!documentId) {
        throw new Error("Google Docs document creation failed");
    }

    try {
        // Place the document inside KnowledgeHub/Posts and attach recovery metadata
        await moveFileToFolder({
            auth,
            fileId: documentId,
            targetFolderId: folders.postsFolderId
        });

        const appProperties = {
            ...(postId ? { postId: String(postId) } : {}),
            ...(sourceType ? { sourceType: String(sourceType) } : {}),
            ...(sourceUrl ? { sourceUrl: String(sourceUrl).slice(0, 120) } : {}),
            ...(Array.isArray(tags) && tags.length > 0 ? { tags: JSON.stringify(tags).slice(0, 120) } : {})
        };
        if (Object.keys(appProperties).length > 0) {
            await drive.files.update({
                fileId: documentId,
                requestBody: { appProperties }
            }).catch((propErr) => {
                console.warn("Failed to set Google Doc appProperties:", propErr.message);
            });
        }
        // Insert ordered text and image segments at their exact intended positions
        const segments = buildDocumentSegments(content, images, sourceUrl);
        let hasInsertedContent = false;
        let embeddedImagesCount = 0;

        for (const segment of segments) {
            if (segment.type === "text") {
                await insertTextAtEnd({
                    docs,
                    documentId,
                    text: segment.text,
                    addSeparator: hasInsertedContent
                });
                hasInsertedContent = true;
            } else if (segment.type === "image") {
                const inserted = await embedSingleImageAtEnd({
                    auth,
                    docs,
                    documentId,
                    img: segment.image,
                    index: segment.index,
                    addSeparator: hasInsertedContent
                });
                if (inserted) {
                    embeddedImagesCount += 1;
                    hasInsertedContent = true;
                }
            }
        }

        // Verify that the document exists and contains content
        const verifyResponse = await docs.documents.get({
            documentId
        });

        if (!verifyResponse.data.documentId) {
            throw new Error("Google Docs document verification failed");
        }

        return {
            documentId,
            documentUrl:
                `https://docs.google.com/document/d/${documentId}/edit`,
            accountId: account._id,
            accountEmail: account.email,
            embeddedImagesCount
        };
    } catch (error) {
        // Clean up partially created Google Doc so failed archives leave no orphans
        try {
            await deleteGoogleDocumentWithAuth({ auth, documentId });
        } catch (cleanupError) {
            console.error(
                `Failed to clean up orphaned Google Doc ${documentId}:`,
                cleanupError.message
            );
        }

        throw error;
    }
};

const collectParagraphsFromElements = (elements = [], out = [], inlineObjects = {}) => {
    for (const element of elements) {
        if (element.paragraph) {
            let line = "";
            const inlineImages = [];

            for (const part of element.paragraph.elements || []) {
                if (part.textRun?.content) {
                    line += part.textRun.content;
                } else if (part.inlineObjectElement?.inlineObjectId) {
                    const objectId = part.inlineObjectElement.inlineObjectId;
                    const embedded = inlineObjects[objectId]?.inlineObjectProperties?.embeddedObject;
                    const uri = embedded?.imageProperties?.contentUri || "";
                    if (uri) {
                        inlineImages.push({
                            objectId,
                            uri,
                            alt: embedded?.title || embedded?.description || ""
                        });
                    }
                }
            }

            out.push({
                text: line.replace(/\r?\n$/, ""),
                style: element.paragraph.paragraphStyle?.namedStyleType || "NORMAL_TEXT",
                isListItem: Boolean(element.paragraph.bullet),
                ...(inlineImages.length > 0 ? { images: inlineImages } : {})
            });
        } else if (element.table?.tableRows) {
            for (const row of element.table.tableRows) {
                for (const cell of row.tableCells || []) {
                    collectParagraphsFromElements(cell.content, out, inlineObjects);
                }
            }
        }
    }

    return out;
};

const extractTextFromGoogleDoc = (docData = {}) => {
    const paragraphs = collectParagraphsFromElements(
        docData.body?.content || [],
        [],
        docData.inlineObjects || {}
    );
    const text = paragraphs.map((p) => p.text).join("\n").trim();

    return {
        documentId: docData.documentId || null,
        title: docData.title || "",
        paragraphs,
        text
    };
};

const getGoogleDocumentContent = async ({ documentId, userId, accountId = null }) => {
    if (!documentId) {
        throw new Error("Document ID is required");
    }

    const { auth } = await createGoogleClient({ userId, accountId });

    const docs = google.docs({
        version: "v1",
        auth
    });

    const response = await docs.documents.get({
        documentId
    });

    if (!response.data?.documentId) {
        throw new Error("Google Docs document not found");
    }

    return extractTextFromGoogleDoc(response.data);
};

const updateGoogleDocumentContent = async ({
    documentId,
    title,
    content,
    sourceUrl = "",
    images = [],
    userId,
    accountId = null
}) => {
    if (!documentId) {
        throw new Error("Document ID is required");
    }

    const { auth } = await createGoogleClient({ userId, accountId });
    const docs = google.docs({ version: "v1", auth });
    const drive = google.drive({ version: "v3", auth });

    if (typeof title === "string" && title.trim()) {
        await drive.files.update({
            fileId: documentId,
            requestBody: { name: title.trim() }
        });
    }

    if (typeof content === "string" && content.trim()) {
        const currentDoc = await docs.documents.get({ documentId });
        const bodyElements = currentDoc.data?.body?.content || [];
        const lastEnd = bodyElements[bodyElements.length - 1]?.endIndex || 2;
        const deleteEnd = lastEnd - 1;

        if (deleteEnd > 1) {
            await docs.documents.batchUpdate({
                documentId,
                requestBody: {
                    requests: [
                        {
                            deleteContentRange: {
                                range: {
                                    startIndex: 1,
                                    endIndex: deleteEnd
                                }
                            }
                        }
                    ]
                }
            });
        }

        const segments = buildDocumentSegments(content.trim(), images, sourceUrl);
        let hasInsertedContent = false;

        for (const segment of segments) {
            if (segment.type === "text") {
                await insertTextAtEnd({
                    docs,
                    documentId,
                    text: segment.text,
                    addSeparator: hasInsertedContent
                });
                hasInsertedContent = true;
            } else if (segment.type === "image") {
                const inserted = await embedSingleImageAtEnd({
                    auth,
                    docs,
                    documentId,
                    img: segment.image,
                    index: segment.index,
                    addSeparator: hasInsertedContent
                });
                if (inserted) {
                    hasInsertedContent = true;
                }
            }
        }
    }

    return {
        documentId,
        documentUrl: `https://docs.google.com/document/d/${documentId}/edit`
    };
};

const getGoogleDocInlineImageBuffer = async ({
    documentId,
    objectId,
    userId,
    accountId = null
}) => {
    if (!documentId || !objectId) {
        throw new Error("Document ID and inline object ID are required");
    }

    const { auth } = await createGoogleClient({ userId, accountId });
    const docs = google.docs({ version: "v1", auth });
    const response = await docs.documents.get({ documentId });

    const embedded = response.data?.inlineObjects?.[objectId]?.inlineObjectProperties?.embeddedObject;
    const contentUri = embedded?.imageProperties?.contentUri || "";
    if (!contentUri) {
        throw new Error("Embedded image URI not found in Google Doc");
    }

    try {
        const authRes = await auth.request({
            url: contentUri,
            responseType: "arraybuffer"
        });
        const contentType = (authRes.headers?.["content-type"] || "image/jpeg").split(";")[0].trim();
        return {
            buffer: Buffer.from(authRes.data),
            mimeType: contentType.startsWith("image/") ? contentType : "image/jpeg"
        };
    } catch {
        const plainRes = await fetch(contentUri);
        if (!plainRes.ok) {
            throw new Error(`Failed to fetch embedded image (${plainRes.status})`);
        }
        const contentType = (plainRes.headers.get("content-type") || "image/jpeg").split(";")[0].trim();
        return {
            buffer: Buffer.from(await plainRes.arrayBuffer()),
            mimeType: contentType.startsWith("image/") ? contentType : "image/jpeg"
        };
    }
};

module.exports = {
    createGoogleDocument,
    updateGoogleDocumentContent,
    deleteGoogleDocument,
    getGoogleDocumentContent,
    getGoogleDocInlineImageBuffer,
    extractTextFromGoogleDoc,
    buildDocumentSegments
};