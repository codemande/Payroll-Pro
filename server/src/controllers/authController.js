import User, { publicUser } from "../models/User.model.js";
import Profile from "../models/Profile.model.js";
import Role from "../models/Role.model.js";
import PortalAccount from "../models/PortalAccount.model.js";
import Employee from "../models/Employee.model.js";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { validate } from "../utils/validators.js";
import { registerSchema, loginSchema } from "../utils/schemas.js";
import { recordAudit } from "../utils/audit.js";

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
    const parsed = validate(req.body, registerSchema);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const { email, password, fullName, role } = parsed.value;

    if (role !== undefined && role !== null && !["admin", "user"].includes(role)) {
      return res.status(400).json({ message: 'Role must be "admin" or "user"' });
    }

    const isFirstUser = !(await User.hasAny());

    if (await User.findByEmail(email)) {
      return res.status(400).json({ message: "Email already registered" });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    user = await User.create({ email, passwordHash });

    await Profile.create({ userId: user.id, fullName });

    if (isFirstUser || role === "admin") {
      await Role.create({ userId: user.id, role: "admin" });
    }

    const newRole = isFirstUser || role === "admin" ? "admin" : null;
    await recordAudit(
      req,
      {
        action: "user.create", entityType: "user", entityId: user.id, entityLabel: email,
        summary: isFirstUser ? `Created the first administrator login ${email}` : `Created the login ${email}${newRole ? " (administrator)" : ""}`,
        changes: { email: { to: email }, role: { to: newRole ?? "user" } },
      },
      // The very first account has nobody signed in yet: it is its own actor.
      isFirstUser || !req.user?.id ? { actor: { actorId: user.id, actorEmail: user.email, actorRole: newRole } } : {}
    );
    res.status(201).json({ message: "User created" });
  } catch (error) {
    if (user) await User.remove(user.id).catch(() => {}); // roll back partial signup
    res.status(500).json({ message: error.message });
  }
};

// SignIn controller
const login = async (req, res) => {
  try {
    const parsed = validate(req.body, loginSchema);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const { email, password } = parsed.value;

    const user = await User.findByEmail(email);

    if (!user) {
      return res.status(400).json({ message: "Invalid credentials" });
    }

    const match = await bcrypt.compare(password, user.passwordHash);

    const role = await Role.roleOf(user.id);
    const actor = { actorId: user.id, actorEmail: user.email, actorRole: role };

    if (!match) {
      // Only attempts on a real account are logged (never the text typed for an unknown email or any password), and at most one per 5 minutes per account.
      await recordAudit(null, { action: "auth.login_failed", entityType: "user", entityId: user.id, entityLabel: user.email, summary: `Failed sign-in (wrong password) for ${user.email}` }, { actor, throttleKey: `fail:${user.id}`, throttleMs: 5 * 60 * 1000 });
      return res.status(400).json({ message: "Invalid credentials" });
    }

    // Employee portal logins can be disabled by an admin
    if (role === "employee") {
      const account = await PortalAccount.findByUser(user.id);
      if (!account || !account.isActive) {
        await recordAudit(null, { action: "auth.login_failed", entityType: "user", entityId: user.id, entityLabel: user.email, summary: `Blocked sign-in: the portal login ${user.email} is disabled` }, { actor, throttleKey: `fail:${user.id}`, throttleMs: 5 * 60 * 1000 });
        return res.status(403).json({ message: "This portal account is disabled. Please contact your administrator.", code: "ACCOUNT_DISABLED" });
      }
      await PortalAccount.update(account.id, { lastLoginAt: new Date().toISOString() }).catch(() => {});
    }

    await recordAudit(null, { action: "auth.login", entityType: "user", entityId: user.id, entityLabel: user.email, summary: `${user.email} signed in` }, { actor });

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

// Read-only demo sign-in (no password). Only ever signs in the account named by DEMO_USER_EMAIL
// (default below) and only if that account has the "viewer" role, so it can never open an admin account.
export const DEMO_EMAIL = (process.env.DEMO_USER_EMAIL || "demo@payrollpro.example").trim().toLowerCase();

const demoLogin = async (req, res) => {
  try {
    const user = await User.findByEmail(DEMO_EMAIL);
    if (!user || (await Role.roleOf(user.id)) !== "viewer") {
      return res.status(404).json({ message: "The demo account is not set up on this server." });
    }
    await recordAudit(null, { action: "auth.demo_login", entityType: "user", entityId: user.id, entityLabel: user.email, summary: "A visitor opened the read-only demo" }, { actor: { actorId: user.id, actorEmail: user.email, actorRole: "viewer" }, throttleKey: "demo:viewer", throttleMs: 10 * 60 * 1000 });
    const token = jwt.sign({ id: user.id }, process.env.JWT_SECRET, { expiresIn: "2h" });
    res
      .cookie("token", token, { ...cookieOptions, maxAge: 2 * 60 * 60 * 1000 })
      .json({ message: "Demo login successful", user: { id: user.id, _id: user.id, email: user.email } });
  } catch (error) {
    console.error("Demo login error:", error);
    res.status(500).json({ message: "Demo login failed" });
  }
};

// Read-only demo EMPLOYEE sign-in (no password) for the "Try the employee portal" button.
// Only ever signs in the account named by DEMO_EMPLOYEE_EMAIL and only if it is a demo-flagged, active employee
// portal account, so it can never open a real employee's or an admin's account.
export const DEMO_EMPLOYEE_EMAIL = (process.env.DEMO_EMPLOYEE_EMAIL || "demo.employee@payrollpro.example").trim().toLowerCase();

const demoEmployeeLogin = async (req, res) => {
  try {
    const user = await User.findByEmail(DEMO_EMPLOYEE_EMAIL);
    const account = user && (await Role.roleOf(user.id)) === "employee" ? await PortalAccount.findByUser(user.id) : null;
    if (!account || !account.isDemo || !account.isActive) {
      return res.status(404).json({ message: "The employee portal demo is not set up on this server." });
    }
    await recordAudit(null, { action: "auth.demo_login", entityType: "user", entityId: user.id, entityLabel: user.email, summary: "A visitor opened the employee portal demo" }, { actor: { actorId: user.id, actorEmail: user.email, actorRole: "employee" }, throttleKey: "demo:employee", throttleMs: 10 * 60 * 1000 });
    const token = jwt.sign({ id: user.id }, process.env.JWT_SECRET, { expiresIn: "2h" });
    res
      .cookie("token", token, { ...cookieOptions, maxAge: 2 * 60 * 60 * 1000 })
      .json({ message: "Demo login successful", user: { id: user.id, _id: user.id, email: user.email } });
  } catch (error) {
    console.error("Demo employee login error:", error);
    res.status(500).json({ message: "Demo login failed" });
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

    const role = await Role.roleOf(user.id);

    // Employee portal accounts also tell the client who they are and whether a password change is pending.
    let portal = {};
    if (role === "employee") {
      const account = await PortalAccount.findByUser(user.id);
      if (!account || !account.isActive) {
        return res.status(403).json({ message: "This portal account is disabled. Please contact your administrator.", code: "ACCOUNT_DISABLED" });
      }
      const employee = await Employee.findById(account.employeeId);
      portal = {
        mustChangePassword: account.mustChangePassword,
        isDemo: account.isDemo,
        employee: employee && { id: employee.id, employeeNumber: employee.employeeNumber, firstName: employee.firstName, lastName: employee.lastName },
      };
    }

    res.json({
      user: {
        ...publicUser(user),
        role: role || "user",
        ...portal,
      },
    });
  } catch (error) {
    res.status(500).json({ message: "Error fetching user" });
  }
};

export { register, login, demoLogin, demoEmployeeLogin, getMe, logout };
