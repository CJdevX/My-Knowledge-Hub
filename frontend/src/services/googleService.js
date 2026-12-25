import { apiRequest } from "./apiClient";

export const getGoogleAccounts = () => apiRequest("/api/google/accounts");

export const setPrimaryGoogleAccount = (accountId) =>
  apiRequest(`/api/google/accounts/${accountId}/primary`, {
    method: "PATCH",
  });

export const disconnectGoogleAccount = (accountId) =>
  apiRequest(`/api/google/accounts/${accountId}`, {
    method: "DELETE",
  });
