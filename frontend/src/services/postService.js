import { apiRequest, getBackendUrl } from "./apiClient";

const appendFilters = (params, { status, category, platform, favorite } = {}) => {
  if (status) {
    params.set("status", status);
  }
  if (category) {
    params.set("category", category);
  }
  if (platform) {
    params.set("platform", platform);
  }
  if (favorite) {
    params.set("favorite", "true");
  }
};

export const getPosts = ({ page = 1, limit = 20, status, category, platform, favorite } = {}) => {
  const params = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });

  appendFilters(params, { status, category, platform, favorite });
  return apiRequest(`/api/v1/posts?${params.toString()}`);
};

export const searchPostsByTags = (tags, filters = {}) => {
  const query = Array.isArray(tags) ? tags.join(",") : String(tags || "");
  const params = new URLSearchParams({ tag: query });

  appendFilters(params, filters);
  return apiRequest(`/api/v1/posts/search?${params.toString()}`);
};

export const getPostById = (postId) =>
  apiRequest(`/api/v1/posts/${postId}`);

export const previewPostUrl = (url) =>
  apiRequest("/api/v1/posts/preview", {
    method: "POST",
    body: { url },
  });

export const createPost = (payload) =>
  apiRequest("/api/v1/posts", {
    method: "POST",
    body: payload,
  });

export const updatePost = (postId, payload) =>
  apiRequest(`/api/v1/posts/${postId}`, {
    method: "PUT",
    body: payload,
  });

export const deletePost = (postId) =>
  apiRequest(`/api/v1/posts/${postId}`, {
    method: "DELETE",
  });

export const archivePost = (postId, content, accountId = null, images = undefined) =>
  apiRequest(`/api/v1/posts/${postId}/archive`, {
    method: "POST",
    body: {
      content,
      ...(accountId ? { accountId } : {}),
      ...(images !== undefined ? { images } : {}),
    },
  });

export const getPostContent = (postId) =>
  apiRequest(`/api/v1/posts/${postId}/content`);

export const getPostImageUrl = (postId, imageId) =>
  getBackendUrl(`/api/v1/posts/${postId}/images/${imageId}`);

export const getPostDocImageUrl = (postId, objectId, index = 0) =>
  getBackendUrl(`/api/v1/posts/${postId}/doc-images/${encodeURIComponent(objectId)}?index=${index}`);
