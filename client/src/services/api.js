import axios from "axios";

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL,
  withCredentials: true,
});

// A 401 from any data request means the session expired: tell the app so it can go back to the login page.
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const url = error.config?.url || "";
    if (error.response?.status === 401 && !url.includes("/auth/")) {
      window.dispatchEvent(new Event("auth:expired"));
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
