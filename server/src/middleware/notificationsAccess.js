// Guard for /api/notifications. Everyone with a working login has a bell: administrators, HR, the read-only demo viewer
// and employees. Like the other guards it decides from the database on every request, never from the token.
//   - a deactivated login, or one that still has a temporary password, is refused (same codes as the other guards)
//   - the demo viewer and the demo employee can read but not change anything (code DEMO_READ_ONLY)
// On success req.notify = { role, readOnly }. The notifications of a request are ALWAYS those of req.user.id.
import Role from "../models/Role.model.js";
import PortalAccount from "../models/PortalAccount.model.js";
import { STAFF_ROLES } from "../utils/permissions.js";
import { DEMO_READ_ONLY_MESSAGE } from "./access.js";

export const notificationsAccess = async (req, res, next) => {
  try {
    const { role, active, mustChangePassword } = await Role.accessOf(req.user.id);
    if (STAFF_ROLES.includes(role)) {
      if (!active) return res.status(403).json({ message: "This login has been deactivated. Please contact your administrator.", code: "ACCOUNT_DISABLED" });
      if (mustChangePassword) return res.status(403).json({ message: "Please choose a new password before continuing.", code: "PASSWORD_CHANGE_REQUIRED" });
      req.notify = { role, readOnly: role === "viewer" };
      return next();
    }
    if (role === "employee") {
      const account = await PortalAccount.findByUser(req.user.id);
      if (!account || !account.isActive) return res.status(403).json({ message: "This portal account is disabled. Please contact your administrator.", code: "ACCOUNT_DISABLED" });
      if (account.mustChangePassword) return res.status(403).json({ message: "Please choose a new password before continuing.", code: "PASSWORD_CHANGE_REQUIRED" });
      req.notify = { role, readOnly: account.isDemo };
      return next();
    }
    return res.status(403).json({ message: "Notifications are not available for this login." });
  } catch (error) {
    console.error("Notification access check failed:", error?.message || error);
    res.status(500).json({ message: "Server error" });
  }
};

// For the routes that change something (mark read, settings)
export const notificationsWrite = (req, res, next) => {
  if (req.notify?.readOnly) return res.status(403).json({ message: DEMO_READ_ONLY_MESSAGE, code: "DEMO_READ_ONLY" });
  next();
};
