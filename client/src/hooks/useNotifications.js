import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import api from "../services/api";

// Data hooks for the bell and the notifications page. Everything is the signed-in user's own (the server scopes it).

// Polls once a minute and when the tab gets focus again. A failed request just shows no badge.
export const useUnreadCount = (enabled = true) =>
  useQuery({
    queryKey: ["notifications", "unread"],
    queryFn: async () => (await api.get("/notifications/unread-count")).data,
    enabled,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    retry: false,
  });

export const useNotificationList = ({ page, unreadOnly }) =>
  useQuery({
    queryKey: ["notifications", "list", page, unreadOnly],
    queryFn: async () => (await api.get("/notifications", { params: { page, pageSize: 20, ...(unreadOnly ? { unread: "true" } : {}) } })).data,
    placeholderData: (previous) => previous,
  });

export const useMarkRead = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id) => (await api.post(`/notifications/${id}/read`)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }),
  });
};

export const useMarkAllRead = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => (await api.post("/notifications/read-all")).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }),
  });
};

export const usePreferences = () =>
  useQuery({ queryKey: ["notification-prefs"], queryFn: async () => (await api.get("/notifications/preferences")).data });

export const useUpdatePreferences = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (patch) => (await api.put("/notifications/preferences", patch)).data,
    // The switch moves at once; it springs back if the server refuses
    onMutate: (patch) => {
      const before = qc.getQueryData(["notification-prefs"]);
      qc.setQueryData(["notification-prefs"], (old) => ({ ...old, ...patch }));
      return { before };
    },
    onError: (_err, _patch, ctx) => ctx?.before && qc.setQueryData(["notification-prefs"], ctx.before),
    onSuccess: (data) => qc.setQueryData(["notification-prefs"], data),
  });
};
