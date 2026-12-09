// Staff user management (administrators only): invite a user, change a role, deactivate or reactivate a login,
// reset a password. There is no email sending (free tier), so an invite creates the login right away with a random
// temporary password that is returned ONCE in the response of that request (Cache-Control: no-store). Only its bcrypt
// hash is stored, it is never logged or written to the audit log, and the new user must replace it at first sign-in.
import bcrypt from "bcryptjs";
import User from "../models/User.model.js";
import Profile from "../models/Profile.model.js";
import Role from "../models/Role.model.js";
import StaffAccount from "../models/StaffAccount.model.js";
import TwoFactor from "../models/TwoFactor.model.js";
import { sendDbError } from "../utils/httpErrors.js";
import { validate } from "../utils/validators.js";
import { generateTempPassword } from "../utils/portal.js";
import { recordAudit } from "../utils/audit.js";
import { ASSIGNABLE_ROLES, STAFF_ROLES, ROLE_INFO } from "../utils/permissions.js";
import { DEMO_EMAIL } from "./authController.js";

const inviteSchema = {
  fullName: { type: "string", label: "Full name", required: true, max: 100 },
  email: { type: "string", label: "Email", required: true, max: 254, email: true },
  role: { type: "string", label: "Role", required: true, oneOf: ASSIGNABLE_ROLES },
};

const updateSchema = {
  role: { type: "string", label: "Role", oneOf: ASSIGNABLE_ROLES },
  isActive: { type: "boolean", label: "Active status" },
};

const noStore = (res) => res.set("Cache-Control", "no-store");
const roleName = (role) => ROLE_INFO[role]?.label ?? role;
const nameOf = (u) => (u.fullName ? `${u.fullName} (${u.email})` : u.email);

// The database cannot take the new role or table until migration 009 has been run: say so instead of a bare 500.
const migrationHint = (error) =>
  error?.code === "23514" || /staff_accounts|roles_role_check|PGRST205|42P01/i.test(`${error?.code} ${error?.message}`)
    ? "The database is not ready for this yet. Run server/supabase/migrations/009_staff_roles.sql in the Supabase SQL editor, then try again."
    : null;

const present = (u, selfId) => ({ ...u, isSelf: u.id === selfId, isDemo: u.email === DEMO_EMAIL });

// GET /api/users -> every staff login (admin / hr / viewer) and the roles that can be given
export const listUsers = async (req, res) => {
  try {
    const [users, mfaIds] = await Promise.all([StaffAccount.list(), TwoFactor.enabledUserIds()]);
    res.json({
      users: users.map((u) => present({ ...u, twoFactorEnabled: mfaIds.has(u.id) }, req.user.id)),
      roles: ASSIGNABLE_ROLES.map((value) => ({ value, ...ROLE_INFO[value] })),
    });
  } catch (error) {
    sendDbError(res, error, "Failed to load the users");
  }
};

// POST /api/users { fullName, email, role } -> { user, temporaryPassword }
export const inviteUser = async (req, res) => {
  let user;
  try {
    const parsed = validate(req.body ?? {}, inviteSchema);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const { fullName, email, role } = parsed.value;

    const existing = await User.findByEmail(email);
    if (existing) {
      // A login that already exists can be added to THIS company (one login, several companies). Not the demo logins,
      // not employee portal logins, and not someone who is already here.
      const roleHere = await Role.roleOf(existing.id);
      const everywhere = await Role.membershipsOf(existing.id);
      if (roleHere || email === DEMO_EMAIL || everywhere.some((m) => !STAFF_ROLES.includes(m.role)) || !everywhere.length) {
        return res.status(409).json({ message: "That email is already used by another login. Use a different email.", code: "EMAIL_TAKEN" });
      }
      await Role.create({ userId: existing.id, role });
      const profile = await Profile.findByUser(existing.id);
      await recordAudit(req, {
        action: "user.invite", entityType: "user", entityId: existing.id, entityLabel: existing.email,
        summary: `Added the existing login ${existing.email} to this company as ${roleName(role)}`,
        changes: { email: { to: existing.email }, role: { to: role } }, metadata: { existingLogin: true },
      });
      const fresh = (await StaffAccount.list()).find((u) => u.id === existing.id);
      return noStore(res).status(201).json({ user: present(fresh ?? { id: existing.id, email: existing.email, fullName: profile?.fullName ?? fullName, role, isActive: true, mustChangePassword: false }, req.user.id), existingLogin: true });
    }

    const inviter = await User.findById(req.user.id);
    const password = generateTempPassword();
    user = await User.create({ email, passwordHash: await bcrypt.hash(password, 10) });
    await Profile.create({ userId: user.id, fullName });
    await Role.create({ userId: user.id, role });
    const account = await StaffAccount.create({ userId: user.id, mustChangePassword: true, invitedBy: req.user.id, invitedByEmail: inviter?.email ?? null });

    await recordAudit(req, {
      action: "user.invite", entityType: "user", entityId: user.id, entityLabel: user.email,
      summary: `Invited ${fullName} (${user.email}) as ${roleName(role)}`,
      changes: { fullName: { to: fullName }, email: { to: user.email }, role: { to: role } },
      metadata: { oneTimeLogin: true }, // the temporary password itself is never recorded
    });

    noStore(res).status(201).json({
      user: present({ id: user.id, email: user.email, fullName, role, isActive: true, mustChangePassword: account.mustChangePassword, invitedByEmail: account.invitedByEmail, lastLoginAt: null, createdAt: user.createdAt }, req.user.id),
      temporaryPassword: password,
    });
  } catch (error) {
    if (user) await User.remove(user.id).catch(() => {}); // roll back a half-made login
    const hint = migrationHint(error);
    if (hint) return res.status(409).json({ message: hint, code: "MIGRATION_REQUIRED" });
    sendDbError(res, error, "Failed to invite the user", "A login with that email");
  }
};

// Loads the staff login named in the URL, or answers the request and returns null.
const loadTarget = async (req, res) => {
  // Only logins that belong to the CURRENT company can be found here (the list is scoped by the roles table).
  const member = (await StaffAccount.list()).find((u) => u.id === req.params.id);
  if (!member) {
    res.status(404).json({ message: "No staff login with that id." });
    return null;
  }
  return { id: member.id, email: member.email, role: member.role, fullName: member.fullName ?? null, isActive: member.isActive, mustChangePassword: member.mustChangePassword };
};

const refuseIfProtected = (req, res, target, what) => {
  if (target.email === DEMO_EMAIL) {
    res.status(409).json({ message: "The public demo account cannot be changed here.", code: "DEMO_ACCOUNT" });
    return true;
  }
  if (target.id === req.user.id) {
    res.status(409).json({ message: `You cannot ${what} your own login. Ask another administrator to do it.`, code: "SELF_CHANGE" });
    return true;
  }
  return false;
};

const lastAdminReply = (res) =>
  res.status(409).json({ message: "This is the last active administrator. Make another user an administrator first.", code: "LAST_ADMIN" });

// PUT /api/users/:id { role?, isActive? }
export const updateUser = async (req, res) => {
  try {
    const parsed = validate(req.body ?? {}, updateSchema, { partial: true });
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const { role, isActive } = parsed.value;
    if (role === undefined && isActive === undefined) return res.status(400).json({ message: "Nothing to change. Send a role or isActive." });

    const target = await loadTarget(req, res);
    if (!target) return;
    const changesRole = role !== undefined && role !== target.role;
    const changesActive = isActive !== undefined && isActive !== target.isActive;
    if (!changesRole && !changesActive) return res.json({ user: present(target, req.user.id) });
    if (refuseIfProtected(req, res, target, changesRole ? "change the role of" : "deactivate")) return;

    const losesAdmin = target.role === "admin" && target.isActive && ((changesRole && role !== "admin") || (changesActive && isActive === false));
    if (losesAdmin && (await StaffAccount.countActiveAdmins()) <= 1) return lastAdminReply(res);

    try {
      if (changesRole) await Role.setStaffRole(target.id, role);
      if (changesActive) {
        await Role.setActive(target.id, isActive); // in THIS company only
        const legacy = await StaffAccount.findByUser(target.id);
        if (legacy && !legacy.isActive) await StaffAccount.upsert(target.id, { isActive: true }); // clears an old whole-login switch, so the company switch is the one that counts
      }
    } catch (error) {
      if (error?.code === "P0001") return lastAdminReply(res); // the database guard (two admins acting at the same moment)
      throw error;
    }

    const entries = [];
    if (changesRole) {
      entries.push({
        action: "user.role_change", entityType: "user", entityId: target.id, entityLabel: target.email,
        summary: `Changed the role of ${nameOf(target)} from ${roleName(target.role)} to ${roleName(role)}`,
        changes: { role: { from: target.role, to: role } },
      });
    }
    if (changesActive) {
      entries.push({
        action: isActive ? "user.reactivate" : "user.deactivate", entityType: "user", entityId: target.id, entityLabel: target.email,
        summary: `${isActive ? "Reactivated" : "Deactivated"} the login of ${nameOf(target)}`,
        changes: { isActive: { from: target.isActive, to: isActive } },
      });
    }
    await recordAudit(req, entries);

    const fresh = (await StaffAccount.list()).find((u) => u.id === target.id);
    res.json({ user: present(fresh ?? { ...target, role: role ?? target.role, isActive: isActive ?? target.isActive }, req.user.id) });
  } catch (error) {
    const hint = migrationHint(error);
    if (hint) return res.status(409).json({ message: hint, code: "MIGRATION_REQUIRED" });
    sendDbError(res, error, "Failed to update the user");
  }
};

// POST /api/users/:id/reset-password -> { temporaryPassword }, the user must choose their own at the next sign-in
export const resetUserPassword = async (req, res) => {
  try {
    const target = await loadTarget(req, res);
    if (!target) return;
    if (refuseIfProtected(req, res, target, "reset the password of")) return;

    const password = generateTempPassword();
    await User.setPassword(target.id, await bcrypt.hash(password, 10));
    await StaffAccount.upsert(target.id, { mustChangePassword: true });
    await recordAudit(req, {
      action: "user.reset_password", entityType: "user", entityId: target.id, entityLabel: target.email,
      summary: `Reset the password of ${nameOf(target)}`, metadata: { oneTimeLogin: true },
    });
    noStore(res).json({ user: present({ ...target, mustChangePassword: true }, req.user.id), temporaryPassword: password });
  } catch (error) {
    const hint = migrationHint(error);
    if (hint) return res.status(409).json({ message: hint, code: "MIGRATION_REQUIRED" });
    sendDbError(res, error, "Failed to reset the password");
  }
};

// POST /api/users/:id/disable-2fa -> for someone who lost their authenticator device and backup codes.
// They can sign in with just their password afterwards and set 2FA up again from the Security page.
export const disableUserTwoFactor = async (req, res) => {
  try {
    const target = await loadTarget(req, res);
    if (!target) return;
    if (refuseIfProtected(req, res, target, "turn off two-factor sign-in for")) return;
    const mfa = await TwoFactor.findByUser(target.id);
    if (!mfa?.enabled) return res.status(409).json({ message: "Two-factor sign-in is not turned on for this login.", code: "NOT_ENABLED" });

    await TwoFactor.remove(target.id);
    await recordAudit(req, {
      action: "user.disable_2fa", entityType: "user", entityId: target.id, entityLabel: target.email,
      summary: `Turned off two-factor sign-in for ${nameOf(target)}`,
    });
    res.json({ user: present({ ...target, twoFactorEnabled: false }, req.user.id) });
  } catch (error) {
    sendDbError(res, error, "Failed to turn off two-factor sign-in");
  }
};
