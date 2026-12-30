import { apiRequest, getBackendUrl } from "./apiClient";

const appendFilters = (
  params,
  { status, category, platform, favorite, archived, dateFrom, dateTo, sort } = {}
) => {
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
  if (archived !== undefined && archived !== "") {
    params.set("archived", String(archived));
  }
  if (dateFrom) {
    params.set("dateFrom", dateFrom);
  }
  if (dateTo) {
    params.set("dateTo", dateTo);
  }
  if (sort) {
    params.set("sort", sort);
  }
};

export const getDashboardStats = () => apiRequest("/api/dashboard/stats");

export const getDashboardRecent = (limit = 5) =>
  apiRequest(`/api/dashboard/recent?limit=${limit}`);

export const getPosts = ({
  page = 1,
  limit = 20,
  status,
  category,
  platform,
  favorite,
  archived,
  dateFrom,
  dateTo,
  sort,
} = {}) => {
  const params = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });

  appendFilters(params, {
    status,
    category,
    platform,
    favorite,
    archived,
    dateFrom,
    dateTo,
    sort,
  });
  return apiRequest(`/api/v1/posts?${params.toString()}`);
};

export const searchPostsByTags = (tags, filters = {}) => {
  const params = new URLSearchParams();
  const queryTags = Array.isArray(tags) ? tags.join(",") : String(tags || "").trim();
  if (queryTags) {
    params.set("tag", queryTags);
  }
  if (filters.q) {
    params.set("q", filters.q);
  }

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

export const archiveLibraryPost = (postId) =>
  apiRequest(`/api/v1/posts/${postId}/archive`, {
    method: "PATCH",
  });

export const restoreLibraryPost = (postId) =>
  apiRequest(`/api/v1/posts/${postId}/restore`, {
    method: "PATCH",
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
