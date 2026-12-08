// Admin side of the employee portal: create, reset, disable and remove an employee's login.
// The temporary password is returned in the response of the request that created it, once, with Cache-Control: no-store.
// It is never written to a log, and only its bcrypt hash is stored.
import bcrypt from "bcryptjs";
import Employee from "../models/Employee.model.js";
import User from "../models/User.model.js";
import Profile from "../models/Profile.model.js";
import Role from "../models/Role.model.js";
import PortalAccount from "../models/PortalAccount.model.js";
import { sendDbError } from "../utils/httpErrors.js";
import { validate } from "../utils/validators.js";
import { portalAccountSchema, portalAccountUpdateSchema } from "../utils/schemas.js";
import { generateTempPassword, publicAccount } from "../utils/portal.js";
import { recordAudit, employeeLabel as auditLabel } from "../utils/audit.js";

// Portal login entries never include a password (not even a temporary one): only who, when and what happened.
const portalEntry = (employee, action, summary, extra = {}) => ({
  action, entityType: "portal_account", entityId: employee.id, entityLabel: auditLabel(employee), employeeId: employee.id,
  summary: `${summary} ${auditLabel(employee)}`, ...extra,
});

const noStore = (res) => res.set("Cache-Control", "no-store");

const loadAccount = async (employeeId) => {
  const employee = await Employee.findById(employeeId);
  if (!employee) return { error: { status: 404, message: "Employee not found" } };
  const account = await PortalAccount.findByEmployee(employee.id);
  return { employee, account };
};

// GET /api/employees/:id/portal-account -> { account: {...} | null, suggestedEmail }
const getPortalAccount = async (req, res) => {
  try {
    const { employee, account, error } = await loadAccount(req.params.id);
    if (error) return res.status(error.status).json({ message: error.message });
    const user = account ? await User.findById(account.userId) : null;
    res.json({ account: publicAccount(account, user?.email), suggestedEmail: employee.email || null });
  } catch (error) {
    sendDbError(res, error, "Failed to load the portal account");
  }
};

// POST /api/employees/:id/portal-account { email?, password? }
// No password -> a random temporary one is generated and returned once. Either way the employee must change it at first login.
const createPortalAccount = async (req, res) => {
  let user;
  try {
    const { employee, account, error } = await loadAccount(req.params.id);
    if (error) return res.status(error.status).json({ message: error.message });
    if (account) return res.status(409).json({ message: "This employee already has a portal login.", code: "PORTAL_EXISTS" });

    const parsed = validate(req.body ?? {}, portalAccountSchema);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const email = parsed.value.email ?? employee.email;
    if (!email) return res.status(400).json({ message: "Enter the email this employee will sign in with." });
    const checked = validate({ email }, portalAccountSchema);
    if (checked.error) return res.status(400).json({ message: checked.error });

    if (await User.findByEmail(email)) {
      return res.status(409).json({ message: "That email is already used by another login. Use a different email.", code: "EMAIL_TAKEN" });
    }

    const generated = parsed.value.password === undefined;
    const password = generated ? generateTempPassword() : parsed.value.password;
    user = await User.create({ email, passwordHash: await bcrypt.hash(password, 10) });
    await Profile.create({ userId: user.id, fullName: `${employee.firstName || ""} ${employee.lastName || ""}`.trim() || employee.employeeNumber });
    await Role.create({ userId: user.id, role: "employee" });
    const created = await PortalAccount.create({ userId: user.id, employeeId: employee.id, mustChangePassword: true });
    await recordAudit(req, portalEntry(employee, "portal_account.create", "Created a portal login for", {
      changes: { email: { to: user.email }, mustChangePassword: { to: true } }, metadata: { temporaryPasswordGenerated: generated },
    }));

    noStore(res).status(201).json({
      account: publicAccount(created, user.email),
      ...(generated ? { temporaryPassword: password } : {}),
    });
  } catch (error) {
    if (user) await User.remove(user.id).catch(() => {}); // roll back a half-made login
    sendDbError(res, error, "Failed to create the portal login", "A login with that email");
  }
};

// POST /api/employees/:id/portal-account/reset-password { password? } -> new temporary password, change forced again
const resetPortalPassword = async (req, res) => {
  try {
    const { employee, account, error } = await loadAccount(req.params.id);
    if (error) return res.status(error.status).json({ message: error.message });
    if (!account) return res.status(404).json({ message: "This employee has no portal login." });
    if (account.isDemo) return res.status(409).json({ message: "The demo account has no password to reset." });

    const parsed = validate(req.body ?? {}, { password: portalAccountSchema.password });
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const generated = parsed.value.password === undefined;
    const password = generated ? generateTempPassword() : parsed.value.password;

    await User.setPassword(account.userId, await bcrypt.hash(password, 10));
    const updated = await PortalAccount.update(account.id, { mustChangePassword: true });
    const user = await User.findById(account.userId);
    await recordAudit(req, portalEntry(employee, "portal_account.reset_password", "Reset the portal password of", { metadata: { temporaryPasswordGenerated: generated } }));
    noStore(res).json({ account: publicAccount(updated, user?.email), ...(generated ? { temporaryPassword: password } : {}) });
  } catch (error) {
    sendDbError(res, error, "Failed to reset the password");
  }
};

// PUT /api/employees/:id/portal-account { isActive } -> disable or re-enable the login
const updatePortalAccount = async (req, res) => {
  try {
    const { employee, account, error } = await loadAccount(req.params.id);
    if (error) return res.status(error.status).json({ message: error.message });
    if (!account) return res.status(404).json({ message: "This employee has no portal login." });
    const parsed = validate(req.body ?? {}, portalAccountUpdateSchema);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const updated = await PortalAccount.update(account.id, { isActive: parsed.value.isActive });
    const user = await User.findById(account.userId);
    if (account.isActive !== updated.isActive) {
      await recordAudit(req, portalEntry(employee, updated.isActive ? "portal_account.enable" : "portal_account.disable", updated.isActive ? "Re-enabled the portal login of" : "Disabled the portal login of", {
        changes: { isActive: { from: account.isActive, to: updated.isActive } },
      }));
    }
    res.json({ account: publicAccount(updated, user?.email) });
  } catch (error) {
    sendDbError(res, error, "Failed to update the portal login");
  }
};

// DELETE /api/employees/:id/portal-account -> removes the login (the employee record is untouched)
const deletePortalAccount = async (req, res) => {
  try {
    const { employee, account, error } = await loadAccount(req.params.id);
    if (error) return res.status(error.status).json({ message: error.message });
    if (!account) return res.status(404).json({ message: "This employee has no portal login." });
    const user = await User.findById(account.userId);
    await PortalAccount.removeUser(account.userId);
    await recordAudit(req, portalEntry(employee, "portal_account.delete", "Removed the portal login of", { changes: { email: { from: user?.email ?? null } } }));
    res.json({ message: "Portal login removed" });
  } catch (error) {
    sendDbError(res, error, "Failed to remove the portal login");
  }
};

export { getPortalAccount, createPortalAccount, resetPortalPassword, updatePortalAccount, deletePortalAccount };
