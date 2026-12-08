import Role from "../models/Role.model.js";

// Read access: admins and the read-only demo (viewer) role. Use on GET routes only.
const canView = async (req, res, next) => {
  try {
    const role = await Role.roleOf(req.user.id);
    if (role === "admin" || role === "viewer") return next();
    return res.status(403).json({ message: "Admin access required" });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};

export default canView;
