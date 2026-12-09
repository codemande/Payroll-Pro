import express from "express";
import auth from "../middleware/authMiddleware.js";
import { notificationsAccess, notificationsWrite } from "../middleware/notificationsAccess.js";
import { listNotifications, unreadCount, markRead, markAllRead, getPreferences, updatePreferences } from "../controllers/notificationController.js";

// Every login's own bell. Reads work for every role; changes are refused for the demo accounts (notificationsWrite).
const router = express.Router();

router.use(auth, notificationsAccess);

router.get("/", listNotifications);
router.get("/unread-count", unreadCount);
router.get("/preferences", getPreferences);
router.put("/preferences", notificationsWrite, updatePreferences);
router.post("/read-all", notificationsWrite, markAllRead);
router.post("/:id/read", notificationsWrite, markRead);

export default router;
