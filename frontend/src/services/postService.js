import { apiRequest, getBackendUrl } from "./apiClient";

const appendFilters = (params, { platform, favorite, sort, mode } = {}) => {
  if (platform) {
    params.set("platform", platform);
  }
  if (favorite) {
    params.set("favorite", "true");
  }
  if (sort) {
    params.set("sort", sort);
  }
  if (mode) {
    params.set("mode", mode);
  }
};

export const getDashboardStats = () => apiRequest("/api/dashboard/stats");

export const getDashboardRecent = (limit = 5) =>
  apiRequest(`/api/dashboard/recent?limit=${limit}`);

export const getPosts = ({
  page = 1,
  limit = 20,
  platform,
  favorite,
  sort,
} = {}) => {
  const params = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });

  appendFilters(params, { platform, favorite, sort });
  return apiRequest(`/api/posts?${params.toString()}`);
};

export const searchPostsByTags = (tags, filters = {}) => {
  const params = new URLSearchParams();
  const queryTags = Array.isArray(tags) ? tags.join(",") : String(tags || "").trim();
  if (queryTags) {
    params.set("tag", queryTags);
  }

  appendFilters(params, filters);
  return apiRequest(`/api/search?${params.toString()}`);
};

export const getPostById = (postId) =>
  apiRequest(`/api/posts/${postId}`);

export const previewPostUrl = (url) =>
  apiRequest("/api/posts/preview", {
    method: "POST",
    body: { url },
  });

export const createPost = (payload) =>
  apiRequest("/api/posts", {
    method: "POST",
    body: payload,
  });

export const updatePost = (postId, payload) =>
  apiRequest(`/api/posts/${postId}`, {
    method: "PUT",
    body: payload,
  });

export const deletePost = (postId) =>
  apiRequest(`/api/posts/${postId}`, {
    method: "DELETE",
  });

export const getPostContent = (postId) =>
  apiRequest(`/api/posts/${postId}/content`);

export const getFileUrl = (fileId) =>
  getBackendUrl(`/api/files/${encodeURIComponent(fileId)}`);

export const getPostDocImageUrl = (postId, objectId, index = 0) =>
  getBackendUrl(`/api/posts/${postId}/doc-images/${encodeURIComponent(objectId)}?index=${index}`);
