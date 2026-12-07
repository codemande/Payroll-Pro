import User, { publicUser } from "../models/User.model.js";
import Profile from "../models/Profile.model.js";
import Role from "../models/Role.model.js";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

// Production: client and API are on different sites, so the cookie must be SameSite=None + Secure (HTTPS).
// Development (http://localhost): browsers reject SameSite=None without Secure, so use Lax.
const isProd = process.env.NODE_ENV === "production";
const cookieOptions = {
  httpOnly: true,
  secure: isProd,
  sameSite: isProd ? "none" : "lax",
};

// SignUp controller
// Open only while no users exist (first user becomes the admin).
// After that it requires an authenticated admin (see authRoutes.js).
const register = async (req, res) => {
  let user;
  try {
    const { email, password, fullName, role } = req.body;

    if (![email, password, fullName].every((v) => typeof v === "string" && v.trim() !== "")) {
      return res.status(400).json({ message: "email, password and fullName are required" });
    }
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
      return res.status(400).json({ message: "Email is not valid" });
    }
    if (String(password).length < 8) {
      return res.status(400).json({ message: "Password must be at least 8 characters" });
    }

    const isFirstUser = !(await User.hasAny());

    if (await User.findByEmail(email)) {
      return res.status(400).json({ message: "Email already registered" });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    user = await User.create({ email, passwordHash });

    await Profile.create({ userId: user.id, fullName: String(fullName).trim() });

    if (isFirstUser || role === "admin") {
      await Role.create({ userId: user.id, role: "admin" });
    }

    res.status(201).json({ message: "User created" });
  } catch (error) {
    if (user) await User.remove(user.id).catch(() => {}); // roll back partial signup
    res.status(500).json({ message: error.message });
  }
};

// SignIn controller
const login = async (req, res) => {
  try {
    const { email, password } = req.body;

    const user = typeof email === "string" && typeof password === "string" && email && password ? await User.findByEmail(email) : null;

    if (!user) {
      return res.status(400).json({ message: "Invalid credentials" });
    }

    const match = await bcrypt.compare(password, user.passwordHash);

    if (!match) {
      return res.status(400).json({ message: "Invalid credentials" });
    }

    const token = jwt.sign({ id: user.id }, process.env.JWT_SECRET, { expiresIn: "1d" });

    res
      .cookie("token", token, { ...cookieOptions, maxAge: 24 * 60 * 60 * 1000 }) // 1 day
      .json({
        message: "Login successful",
        user: { id: user.id, _id: user.id, email: user.email },
      });
  } catch (error) {
    console.error("Login error:", error);
    res.status(500).json({ message: "Login failed" });
  }
};

// Logout controller
const logout = (req, res) => {
  res.clearCookie("token", cookieOptions);
  res.json({ message: "Logout successful" });
};

//Current User
const getMe = async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) return res.status(401).json({ message: "User no longer exists" });

    const roleDoc = await Role.findByUser(user.id);

    res.json({
      user: {
        ...publicUser(user),
        role: roleDoc ? roleDoc.role : "user",
      },
    });
  } catch (error) {
    res.status(500).json({ message: "Error fetching user" });
  }
};

export { register, login, getMe, logout };
