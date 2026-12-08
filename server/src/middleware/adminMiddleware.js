import Role from "../models/Role.model.js";

export const DEMO_READ_ONLY_MESSAGE = "Demo mode is read-only. Changes are disabled for the demo account.";

// Write access: admins only. The read-only demo (viewer) role gets a clear message the client can toast.
const isAdmin = async (req, res, next) => {
  try {
    const role = await Role.roleOf(req.user.id);
    if (role === "admin") return next();
    if (role === "viewer") {
      return res.status(403).json({ message: DEMO_READ_ONLY_MESSAGE, code: "DEMO_READ_ONLY" });
    }
    return res.status(403).json({ message: "Admin access required" });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};

export default isAdmin;
