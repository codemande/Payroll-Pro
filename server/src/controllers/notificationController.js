// The bell: a login's own notifications and its email settings. Everything is scoped to req.user.id, so there is no
// id in any URL that could reach somebody else's messages (a foreign notification id looks like a missing one).
import Notification from "../models/Notification.model.js";
import NotificationPrefs from "../models/NotificationPrefs.model.js";
import { missingTable } from "../utils/missingTable.js";
import { sendDbError } from "../utils/httpErrors.js";
import { recordAudit } from "../utils/audit.js";

const UNAVAILABLE = { message: "Notifications are not set up yet. Run migration 011_notifications_email.sql in Supabase.", code: "NOTIFICATIONS_UNAVAILABLE" };

const fail = (res, error, fallback) => {
  if (missingTable(error)) return res.status(503).json(UNAVAILABLE);
  return sendDbError(res, error, fallback);
};

const int = (v, fallback, min, max) => {
  if (v === undefined || v === "") return { value: fallback };
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? { value: n } : { error: true };
};

// GET /api/notifications?unread=true&page=1&pageSize=20 -> { items, total, unread, page, pageSize, available }
export const listNotifications = async (req, res) => {
  try {
    const page = int(req.query.page, 1, 1, 10000);
    const pageSize = int(req.query.pageSize, 20, 1, 50);
    if (page.error || pageSize.error) return res.status(400).json({ message: "page must be 1 or more and pageSize between 1 and 50" });
    if (req.query.unread !== undefined && !["true", "false"].includes(req.query.unread)) return res.status(400).json({ message: "unread must be true or false" });
    try {
      const { items, total } = await Notification.listFor(req.user.id, { unreadOnly: req.query.unread === "true", page: page.value, pageSize: pageSize.value });
      res.json({ items, total, unread: await Notification.unreadCount(req.user.id), page: page.value, pageSize: pageSize.value, available: true });
    } catch (error) {
      // Migration 011 not run: an empty bell instead of an error on every page
      if (missingTable(error)) return res.json({ items: [], total: 0, unread: 0, page: page.value, pageSize: pageSize.value, available: false });
      throw error;
    }
  } catch (error) {
    fail(res, error, "Failed to load notifications");
  }
};

// GET /api/notifications/unread-count -> { count, available }  (the bell asks this every minute)
export const unreadCount = async (req, res) => {
  try {
    try {
      res.json({ count: await Notification.unreadCount(req.user.id), available: true });
    } catch (error) {
      if (missingTable(error)) return res.json({ count: 0, available: false });
      throw error;
    }
  } catch (error) {
    fail(res, error, "Failed to count notifications");
  }
};

// POST /api/notifications/:id/read
export const markRead = async (req, res) => {
  try {
    const n = await Notification.markRead(req.user.id, req.params.id);
    if (!n) return res.status(404).json({ message: "Notification not found" });
    res.json({ ...n, unread: await Notification.unreadCount(req.user.id) });
  } catch (error) {
    fail(res, error, "Failed to mark the notification as read");
  }
};

// POST /api/notifications/read-all
export const markAllRead = async (req, res) => {
  try {
    const marked = await Notification.markAllRead(req.user.id);
    res.json({ marked, unread: 0 });
  } catch (error) {
    fail(res, error, "Failed to mark notifications as read");
  }
};

// GET /api/notifications/preferences
export const getPreferences = async (req, res) => {
  try {
    res.json(await NotificationPrefs.get(req.user.id));
  } catch (error) {
    if (missingTable(error)) return res.json({ emailNotifications: true, emailPayslips: true, available: false });
    fail(res, error, "Failed to load your notification settings");
  }
};

// PUT /api/notifications/preferences { emailNotifications?, emailPayslips? }
export const updatePreferences = async (req, res) => {
  try {
    const body = req.body ?? {};
    const patch = {};
    for (const key of ["emailNotifications", "emailPayslips"]) {
      if (body[key] === undefined) continue;
      if (typeof body[key] !== "boolean") return res.status(400).json({ message: `${key} must be true or false` });
      patch[key] = body[key];
    }
    if (!Object.keys(patch).length) return res.status(400).json({ message: "Nothing to change. Send emailNotifications and/or emailPayslips." });
    const before = await NotificationPrefs.get(req.user.id);
    const after = await NotificationPrefs.set(req.user.id, patch);
    const changes = Object.fromEntries(Object.keys(patch).filter((k) => before[k] !== after[k]).map((k) => [k, { from: before[k], to: after[k] }]));
    if (Object.keys(changes).length) {
      await recordAudit(req, {
        action: "notification.preferences", entityType: "user", entityId: req.user.id,
        summary: `Changed own email settings: ${Object.entries(changes).map(([k, v]) => `${k === "emailPayslips" ? "payslip emails" : "notification emails"} ${v.to ? "on" : "off"}`).join(", ")}`,
        changes,
      });
    }
    res.json(after);
  } catch (error) {
    fail(res, error, "Failed to save your notification settings");
  }
};
