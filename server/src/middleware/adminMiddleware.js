import Role from "../models/Role.model.js";

const isAdmin = async (req, res, next) => {
  try {
    if (!(await Role.isAdmin(req.user.id))) {
      return res.status(403).json({ message: "Admin access required" });
    }

    next();
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};

export default isAdmin;
