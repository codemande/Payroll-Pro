import User, { publicUser } from "../models/User.model.js";
import Profile from "../models/Profile.model.js";
import Role from "../models/Role.model.js";
import PortalAccount from "../models/PortalAccount.model.js";
import StaffAccount from "../models/StaffAccount.model.js";
import Employee from "../models/Employee.model.js";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { validate } from "../utils/validators.js";
import { registerSchema, loginSchema, changePasswordSchema } from "../utils/schemas.js";
import { STAFF_ROLES, permissionsFor } from "../utils/permissions.js";
import { DEMO_READ_ONLY_MESSAGE } from "../middleware/access.js";
import { recordAudit } from "../utils/audit.js";
import TwoFactor from "../models/TwoFactor.model.js";
import { checkSecondFactor, lockedReply } from "../utils/mfa.js";
import Company from "../models/Company.model.js";
import { resolveCompany, COMPANY_HEADER } from "../middleware/company.js";
import { runWithCompany } from "../config/companyContext.js";
import { presentCompany } from "./companyController.js";

// Employee portal accounts belong to one company. Before sign-in is finished there is no company selected, so look
// the account up inside the company the employee belongs to.
const inEmployeeCompany = async (userId, fn) => {
  const m = (await Role.membershipsOf(userId)).find((x) => x.role === "employee");
  return m ? runWithCompany(m.companyId, fn) : null;
};
const portalAccountOf = (userId) => inEmployeeCompany(userId, async () => (await PortalAccount.findByUser(userId)));

// Production: client and API are on different sites, so the cookie must be SameSite=None + Secure (HTTPS).
// Development (http://localhost): browsers reject SameSite=None without Secure, so use Lax.
const isProd = process.env.NODE_ENV === "production";
const cookieOptions = {
  httpOnly: true,
  secure: isProd,
  sameSite: isProd ? "none" : "lax",
};

// Compared against when the email is unknown, so "no such account" takes as long as "wrong password"
// (otherwise response times would reveal which emails have an account).
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 10);

const MFA_TOKEN_MINUTES = 5;
const mfaSecret = () => `${process.env.JWT_SECRET}:mfa-step`;

// Opens the session: the signed login cookie plus the audit entry. Used by the password step (no 2FA) and the 2FA step.
const openSession = async (res, { user, role, actor, via }) => {
  if (role === "employee") {
    await inEmployeeCompany(user.id, async () => {
      const account = await PortalAccount.findByUser(user.id);
      if (account) await PortalAccount.update(account.id, { lastLoginAt: new Date().toISOString() }).catch(() => {});
    });
  }
  if (STAFF_ROLES.includes(role)) await StaffAccount.upsert(user.id, { lastLoginAt: new Date().toISOString() }).catch(() => {});

  await recordAudit(null, { action: "auth.login", entityType: "user", entityId: user.id, entityLabel: user.email, summary: `${user.email} signed in${via ? ` (two-factor: ${via})` : ""}`, ...(via ? { metadata: { twoFactor: via } } : {}) }, { actor });

  const token = jwt.sign({ id: user.id }, process.env.JWT_SECRET, { expiresIn: "1d" });
  res
    .cookie("token", token, { ...cookieOptions, maxAge: 24 * 60 * 60 * 1000 }) // 1 day
    .json({ message: "Login successful", user: { id: user.id, _id: user.id, email: user.email } });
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

    if (isFirstUser) {
      // The very first login starts the first company (rename it and set its currency on the Company page).
      const company = await Company.create({ name: "My Company", currency: "USD", locale: "en-US" });
      await Role.create({ userId: user.id, role: "admin", companyId: company.id });
    } else if (role === "admin") {
      await Role.create({ userId: user.id, role: "admin" }); // into the company this admin is working in (X-Company-Id)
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
      await bcrypt.compare(password, DUMMY_HASH);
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
      const account = await portalAccountOf(user.id);
      if (!account || !account.isActive) {
        await recordAudit(null, { action: "auth.login_failed", entityType: "user", entityId: user.id, entityLabel: user.email, summary: `Blocked sign-in: the portal login ${user.email} is disabled` }, { actor, throttleKey: `fail:${user.id}`, throttleMs: 5 * 60 * 1000 });
        return res.status(403).json({ message: "This portal account is disabled. Please contact your administrator.", code: "ACCOUNT_DISABLED" });
      }
    }

    // Staff logins can be deactivated by an administrator
    if (STAFF_ROLES.includes(role)) {
      const staff = await StaffAccount.findByUser(user.id);
      const access = await Role.accessOf(user.id); // no company selected yet: active = an active membership somewhere
      if ((staff && !staff.isActive) || !access.active) {
        await recordAudit(null, { action: "auth.login_failed", entityType: "user", entityId: user.id, entityLabel: user.email, summary: `Blocked sign-in: the login ${user.email} is deactivated` }, { actor, throttleKey: `fail:${user.id}`, throttleMs: 5 * 60 * 1000 });
        return res.status(403).json({ message: "This login has been deactivated. Please contact your administrator.", code: "ACCOUNT_DISABLED" });
      }

      // Two-factor sign-in: the password was right, so hand out a short-lived "step one done" token instead of the
      // session. It cannot be used as a login cookie (different signing key and purpose); only /auth/2fa/verify accepts it.
      const mfa = await TwoFactor.findByUser(user.id);
      if (mfa?.enabled) {
        const mfaToken = jwt.sign({ id: user.id, purpose: "mfa" }, mfaSecret(), { expiresIn: `${MFA_TOKEN_MINUTES}m` });
        return res.json({ mfaRequired: true, mfaToken, message: "Enter the 6-digit code from your authenticator app." });
      }
    }

    await openSession(res, { user, role, actor });
  } catch (error) {
    console.error("Login error:", error);
    res.status(500).json({ message: "Login failed" });
  }
};

// POST /api/auth/2fa/verify { mfaToken, code }: the second step of a two-factor sign-in.
// `code` is the 6-digit authenticator code or one of the backup codes (each works once).
const verifyTwoFactorLogin = async (req, res) => {
  try {
    const { mfaToken, code } = req.body ?? {};
    if (typeof mfaToken !== "string" || typeof code !== "string" || !code.trim() || code.length > 32) {
      return res.status(400).json({ message: "Enter your verification code." });
    }
    let payload;
    try {
      payload = jwt.verify(mfaToken, mfaSecret());
    } catch {
      return res.status(401).json({ message: "Your sign-in timed out. Please enter your email and password again.", code: "MFA_EXPIRED" });
    }
    if (payload.purpose !== "mfa") return res.status(401).json({ message: "Your sign-in timed out. Please enter your email and password again.", code: "MFA_EXPIRED" });

    const user = await User.findById(payload.id);
    const role = user ? await Role.roleOf(user.id) : null;
    const mfa = user ? await TwoFactor.findByUser(user.id) : null;
    if (!user || !STAFF_ROLES.includes(role) || !mfa?.enabled) {
      return res.status(401).json({ message: "Your sign-in timed out. Please enter your email and password again.", code: "MFA_EXPIRED" });
    }
    const staff = await StaffAccount.findByUser(user.id);
    if ((staff && !staff.isActive) || !(await Role.accessOf(user.id)).active) return res.status(403).json({ message: "This login has been deactivated. Please contact your administrator.", code: "ACCOUNT_DISABLED" });

    const actor = { actorId: user.id, actorEmail: user.email, actorRole: role };
    const result = await checkSecondFactor(mfa, code);
    if (!result.ok) {
      await recordAudit(null, {
        action: "auth.2fa_failed", entityType: "user", entityId: user.id, entityLabel: user.email,
        summary: result.justLocked ? `Two-factor sign-in locked for ${user.email} after repeated wrong codes` : `Wrong two-factor code for ${user.email}`,
      }, { actor, throttleKey: `2fa-fail:${user.id}`, throttleMs: result.justLocked ? 0 : 5 * 60 * 1000 });
      if (result.locked) return lockedReply(res, result.locked);
      return res.status(400).json({ message: "That code is not correct. Check the code in your authenticator app and try again.", code: "MFA_INVALID" });
    }

    if (result.method === "backup code") {
      await recordAudit(null, {
        action: "auth.2fa_backup_used", entityType: "user", entityId: user.id, entityLabel: user.email,
        summary: `${user.email} signed in with a backup code (${result.backupCodesLeft} left)`, metadata: { backupCodesLeft: result.backupCodesLeft },
      }, { actor });
    }
    await openSession(res, { user, role, actor, via: result.method });
  } catch (error) {
    console.error("Two-factor verify error:", error?.message || error);
    res.status(500).json({ message: "Verification failed" });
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
    const account = user && (await Role.roleOf(user.id)) === "employee" ? await portalAccountOf(user.id) : null;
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

//Current User. Also tells the browser which companies this login belongs to and which one is active
// (the X-Company-Id header, else the login's first active company), with the role and permissions THERE.
const getMe = async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) return res.status(401).json({ message: "User no longer exists" });

    const memberships = await Role.membershipsOf(user.id);
    const companies = await Company.findByIds(memberships.map((m) => m.companyId));
    const requested = req.get(COMPANY_HEADER);
    let chosen = null;
    if (requested) {
      chosen = memberships.find((m) => m.companyId === requested);
      if (!chosen) return res.status(403).json({ message: "You do not have access to that company.", code: "COMPANY_FORBIDDEN" });
    } else {
      chosen = memberships.find((m) => m.isActive) ?? memberships[0] ?? null;
    }
    const active = chosen && companies.find((c) => c.id === chosen.companyId);
    const present = (c) => presentCompany(c, memberships.find((m) => m.companyId === c.id));

    const reply = async () => {
      const { role, active: isActive, mustChangePassword } = await Role.accessOf(user.id);
      if (STAFF_ROLES.includes(role) && !isActive) {
        return res.status(403).json({ message: "This login has been deactivated. Please contact your administrator.", code: "ACCOUNT_DISABLED" });
      }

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
          // what this login may do in the active company (see utils/permissions.js): the browser uses it to hide or disable controls
          permissions: permissionsFor(role),
          company: active ? present(active) : null,
          companies: companies.map(present),
          ...(STAFF_ROLES.includes(role) ? { twoFactorEnabled: Boolean((await TwoFactor.findByUser(user.id).catch(() => null))?.enabled), mustChangePassword, fullName: (await Profile.findByUser(user.id).catch(() => null))?.fullName ?? null } : {}),
          ...portal,
        },
      });
    };
    if (active) return await runWithCompany(active.id, reply, active);
    return await reply();
  } catch (error) {
    res.status(500).json({ message: "Error fetching user" });
  }
};

// POST /api/auth/password { currentPassword, newPassword }: staff (admin / hr) change their own password.
// This is also the way out of a temporary password (every other staff route answers PASSWORD_CHANGE_REQUIRED until then).
const changeOwnPassword = async (req, res) => {
  try {
    const { role, active } = await Role.accessOf(req.user.id);
    if (!STAFF_ROLES.includes(role)) return res.status(403).json({ message: "Employee portal logins change their password in the portal." });
    if (!active) return res.status(403).json({ message: "This login has been deactivated. Please contact your administrator.", code: "ACCOUNT_DISABLED" });
    if (role === "viewer") return res.status(403).json({ message: DEMO_READ_ONLY_MESSAGE, code: "DEMO_READ_ONLY" });

    const parsed = validate(req.body ?? {}, changePasswordSchema);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const { currentPassword, newPassword } = parsed.value;

    const user = await User.findById(req.user.id);
    if (!user || !(await bcrypt.compare(currentPassword, user.passwordHash))) {
      return res.status(400).json({ message: "Your current password is not correct." });
    }
    if (newPassword === currentPassword) return res.status(400).json({ message: "Choose a new password that is different from the current one." });

    await User.setPassword(user.id, await bcrypt.hash(newPassword, 10));
    await StaffAccount.upsert(user.id, { mustChangePassword: false, passwordChangedAt: new Date().toISOString() });
    await recordAudit(req, { action: "auth.password_change", entityType: "user", entityId: user.id, entityLabel: user.email, summary: `${user.email} changed their own password`, metadata: { via: "staff account" } });
    res.json({ message: "Password changed" });
  } catch (error) {
    console.error("Change password error:", error?.message || error);
    res.status(500).json({ message: "Failed to change the password" });
  }
};

export { register, login, verifyTwoFactorLogin, demoLogin, demoEmployeeLogin, getMe, logout, changeOwnPassword };
