import { apiRequest } from "./apiClient";

export const getCurrentUser = () => apiRequest("/api/v1/auth/me");
