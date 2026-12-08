import Role from "../models/Role.model.js";
import PortalAccount from "../models/PortalAccount.model.js";
import Employee from "../models/Employee.model.js";
import { DEMO_READ_ONLY_MESSAGE } from "./adminMiddleware.js";

// Guard for every /api/me/* route. It runs AFTER authMiddleware (which reads the JWT cookie) and decides everything
// from the database, never from the request:
//   - the user must have the "employee" role (admins and demo viewers get 403 here, they use the admin API)
//   - the login must be linked to an employee and not disabled
//   - until the first password change, only the password route works (code PASSWORD_CHANGE_REQUIRED)
// On success req.portal = { account, employee, isDemo }. Controllers use req.portal.employee.id and nothing else
// to pick data, so an employee can never ask for somebody else's records by changing an id.
export const portalAccess = ({ allowPasswordChange = false } = {}) => async (req, res, next) => {
  try {
    const role = await Role.roleOf(req.user.id);
    if (role !== "employee") {
      return res.status(403).json({ message: "This area is for employee portal accounts.", code: "NOT_EMPLOYEE" });
    }
    const account = await PortalAccount.findByUser(req.user.id);
    if (!account || !account.isActive) {
      return res.status(403).json({ message: "This portal account is disabled. Please contact your administrator.", code: "ACCOUNT_DISABLED" });
    }
    const employee = await Employee.findById(account.employeeId);
    if (!employee) {
      return res.status(403).json({ message: "This portal account is not linked to an employee record.", code: "ACCOUNT_DISABLED" });
    }
    if (account.mustChangePassword && !allowPasswordChange) {
      return res.status(403).json({ message: "Please choose a new password before continuing.", code: "PASSWORD_CHANGE_REQUIRED" });
    }
    req.portal = { account, employee, isDemo: account.isDemo };
    next();
  } catch (error) {
    console.error("Portal access check failed:", error?.message || error);
    res.status(500).json({ message: "Server error" });
  }
};

// For routes that change data: the demo employee account is read-only (same code as the demo viewer).
export const blockDemoWrites = (req, res, next) => {
  if (req.portal?.isDemo) return res.status(403).json({ message: DEMO_READ_ONLY_MESSAGE, code: "DEMO_READ_ONLY" });
  next();
};
