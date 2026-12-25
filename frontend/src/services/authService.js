import { apiRequest } from "./apiClient";

export const registerUser = (payload) =>
  apiRequest("/api/v1/auth/register", {
    method: "POST",
    body: payload,
  });

export const loginUser = (payload) =>
  apiRequest("/api/v1/auth/login", {
    method: "POST",
    body: payload,
  });

export const logoutUser = () =>
  apiRequest("/api/v1/auth/logout", {
    method: "POST",
  });

export const getCurrentUser = () => apiRequest("/api/v1/auth/me");
