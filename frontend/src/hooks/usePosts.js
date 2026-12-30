import { useCallback, useEffect, useState } from "react";
import { getPosts, searchPostsByTags } from "../services/postService";

export const usePosts = ({
  tagQuery = "",
  keywordQuery = "",
  page = 1,
  limit = 20,
  status = "",
  category = "",
  platform = "",
  favorite = false,
  archived = "",
  dateFrom = "",
  dateTo = "",
  sort = "newest",
  enabled = true,
} = {}) => {
  const [posts, setPosts] = useState([]);
  const [totalPosts, setTotalPosts] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(Boolean(enabled));
  const [error, setError] = useState(null);
  const [reloadToken, setReloadToken] = useState(0);

  const refetch = useCallback(() => {
    setLoading(true);
    setError(null);
    setReloadToken((prev) => prev + 1);
  }, []);

  useEffect(() => {
    if (!enabled) {
      return undefined;
    }

    let active = true;
    const trimmedTag = tagQuery.trim();
    const trimmedKeyword = keywordQuery.trim();
    const filters = {
      status,
      category,
      platform,
      favorite,
      archived,
      dateFrom,
      dateTo,
      sort,
    };

    Promise.resolve()
      .then(() => {
        if (active) {
          setLoading(true);
          setError(null);
        }

        if (trimmedTag || trimmedKeyword) {
          return searchPostsByTags(trimmedTag, {
            ...filters,
            ...(trimmedKeyword ? { q: trimmedKeyword } : {}),
          }).then((res) => ({
            list: res.data || [],
            total: res.count ?? (res.data || []).length,
            pages: 1,
          }));
        }

        return getPosts({ page, limit, ...filters }).then((res) => ({
          list: res.data || [],
          total: res.totalPosts ?? (res.data || []).length,
          pages: Math.max(1, res.totalPages || 1),
        }));
      })
      .then(({ list, total, pages }) => {
        if (active) {
          setPosts(list);
          setTotalPosts(total);
          setTotalPages(pages);
        }
      })
      .catch((err) => {
        if (active) {
          setError(err.message || "Failed to load posts");
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [
    archived,
    category,
    dateFrom,
    dateTo,
    enabled,
    favorite,
    keywordQuery,
    limit,
    page,
    platform,
    reloadToken,
    sort,
    status,
    tagQuery,
  ]);

  return {
    posts,
    totalPosts,
    totalPages,
    loading,
    error,
    refetch,
  };
};
