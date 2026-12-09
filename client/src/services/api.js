import axios from "axios";
import { getStoredCompanyId } from "../lib/currency";

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL,
  withCredentials: true,
});

// The active company travels with every request (the server checks it against the login's memberships in one place).
api.interceptors.request.use((config) => {
  const id = getStoredCompanyId();
  if (id && !config.headers.has("X-Company-Id")) config.headers.set("X-Company-Id", id);
  return config;
});

// A 401 from any data request means the session expired: tell the app so it can go back to the login page.
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const url = error.config?.url || "";
    if (error.response?.status === 401 && !url.includes("/auth/")) {
      window.dispatchEvent(new Event("auth:expired"));
    }
    // The remembered company is no longer one this login belongs to (removed, archived): go back to a company that works.
    if (error.response?.status === 403 && ["COMPANY_FORBIDDEN", "COMPANY_ARCHIVED"].includes(error.response.data?.code)) {
      window.dispatchEvent(new Event("company:invalid"));
    }
    // Too many requests: tell the app so it can show one friendly notice. Only for reads (pages loading data):
    // forms and buttons already show the server's message themselves.
    if (error.response?.status === 429 && (error.config?.method || "get").toLowerCase() === "get") {
      window.dispatchEvent(new CustomEvent("api:rate-limited", { detail: { message: error.response.data?.message } }));
    }
    return Promise.reject(error);
  }
);

export default api;
