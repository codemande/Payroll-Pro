// Route guards, one per kind of access (see utils/permissions.js for the full table). They run AFTER authMiddleware
// and decide from the database on every request, never from the token, so changing a role or deactivating a login
// takes effect immediately, even for a browser that is still signed in.
//
//   canView    admin, hr, viewer     read the everyday data (also tax rules)
//   canWrite   admin, hr             change everyday data; viewer gets 403 DEMO_READ_ONLY
//   adminOnly  admin                 tax rule edits and locking payroll; viewer 403 DEMO_READ_ONLY, hr 403 ADMIN_REQUIRED
//   adminArea  admin                 users page (reads too); viewer and hr get 403 ADMIN_REQUIRED
//   canAudit   admin, viewer         audit log; hr gets 403 ADMIN_REQUIRED
//
// Every guard also refuses a deactivated login (403 ACCOUNT_DISABLED) and a login that still has a temporary
// password (403 PASSWORD_CHANGE_REQUIRED: only the change-password route works until it is replaced).
import Role from "../models/Role.model.js";
import { STAFF_ROLES } from "../utils/permissions.js";

export const DEMO_READ_ONLY_MESSAGE = "Demo mode is read-only. Changes are disabled for the demo account.";
export const ADMIN_REQUIRED_MESSAGE = "Only administrators can do this.";

const guard = ({ allow, write = false, hrMessage = ADMIN_REQUIRED_MESSAGE }) => async (req, res, next) => {
  try {
    const { role, active, mustChangePassword } = await Role.accessOf(req.user.id);

    if (STAFF_ROLES.includes(role) && !active) {
      return res.status(403).json({ message: "This login has been deactivated. Please contact your administrator.", code: "ACCOUNT_DISABLED" });
    }
    if (allow.includes(role)) {
      if (mustChangePassword) {
        return res.status(403).json({ message: "Please choose a new password before continuing.", code: "PASSWORD_CHANGE_REQUIRED" });
      }
      return next();
    }
    if (role === "viewer" && write) return res.status(403).json({ message: DEMO_READ_ONLY_MESSAGE, code: "DEMO_READ_ONLY" });
    if (role === "viewer" || role === "hr") return res.status(403).json({ message: role === "hr" ? hrMessage : ADMIN_REQUIRED_MESSAGE, code: "ADMIN_REQUIRED" });
    return res.status(403).json({ message: "Admin access required" }); // employees and logins without a role
  } catch (error) {
    console.error("Access check failed:", error?.message || error);
    res.status(500).json({ message: "Server error" });
  }
};

export const canView = guard({ allow: ["admin", "hr", "viewer"] });
export const canWrite = guard({ allow: ["admin", "hr"], write: true });
export const adminOnly = guard({ allow: ["admin"], write: true });
export const adminArea = guard({ allow: ["admin"] });
export const canAudit = guard({ allow: ["admin", "viewer"], hrMessage: "The audit log is only available to administrators." });
