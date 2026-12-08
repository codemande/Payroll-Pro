import test from "node:test";
import assert from "node:assert/strict";
import { can, isStaff, mustChangeStaffPassword, visibleNav, userStatus, userRowActions, validateInvite, roleLabel, ROLE_OPTIONS } from "./permissions.js";

const nav = [{ label: "Employees" }, { label: "Tax Rules" }, { label: "Audit Log", permission: "viewAuditLog" }, { label: "Users", permission: "manageUsers" }];

test("can() uses the server's permissions when present, else falls back to the role", () => {
  assert.equal(can({ role: "hr", permissions: { write: true, editTaxRules: false } }, "write"), true);
  assert.equal(can({ role: "hr", permissions: { write: true, editTaxRules: false } }, "editTaxRules"), false);
  assert.equal(can({ role: "admin", permissions: { editTaxRules: false } }, "editTaxRules"), false, "the server's answer wins");
  assert.equal(can({ role: "admin" }, "manageUsers"), true);
  assert.equal(can({ role: "hr" }, "manageUsers"), false);
  assert.equal(can({ role: "hr" }, "editTaxRules"), false);
  assert.equal(can({ role: "hr" }, "write"), true);
  assert.equal(can({ role: "viewer" }, "write"), false);
  assert.equal(can({ role: "viewer" }, "viewAuditLog"), true);
  assert.equal(can({ role: "employee" }, "view"), false);
  assert.equal(can(null, "view"), false);
  assert.equal(can({ role: "admin" }, "nonsense"), false);
});

test("the menu hides what a role cannot open", () => {
  const labels = (role) => visibleNav(nav, { role }).map((i) => i.label);
  assert.deepEqual(labels("admin"), ["Employees", "Tax Rules", "Audit Log", "Users"]);
  assert.deepEqual(labels("hr"), ["Employees", "Tax Rules"]);
  assert.deepEqual(labels("viewer"), ["Employees", "Tax Rules", "Audit Log"]);
});

test("staff who still have a temporary password are held on the account page", () => {
  assert.equal(mustChangeStaffPassword({ role: "hr", mustChangePassword: true }), true);
  assert.equal(mustChangeStaffPassword({ role: "hr", mustChangePassword: false }), false);
  assert.equal(mustChangeStaffPassword({ role: "employee", mustChangePassword: true }), false, "employees have their own screen");
  assert.equal(isStaff({ role: "viewer" }), true);
  assert.equal(isStaff({ role: "employee" }), false);
});

test("labels and status badges", () => {
  assert.equal(roleLabel("hr"), "HR");
  assert.equal(roleLabel("admin"), "Administrator");
  assert.equal(roleLabel("whatever"), "User");
  assert.equal(userStatus({ isActive: false, mustChangePassword: true }).label, "Deactivated");
  assert.equal(userStatus({ isActive: true, mustChangePassword: true }).label, "Invited");
  assert.equal(userStatus({ isActive: true, mustChangePassword: false }).label, "Active");
  assert.deepEqual(ROLE_OPTIONS.map((r) => r.value), ["hr", "admin", "viewer"]);
});

test("row actions: you and the demo account are protected", () => {
  assert.equal(userRowActions({ isSelf: true }).role, false);
  assert.match(userRowActions({ isSelf: true }).reason, /own role/);
  assert.equal(userRowActions({ isDemo: true }).status, false);
  assert.deepEqual(userRowActions({}), { reason: null, role: true, status: true, reset: true, twoFactor: false });
  assert.equal(userRowActions({ twoFactorEnabled: true }).twoFactor, true, "the 2FA reset is offered only where 2FA is on");
  assert.equal(userRowActions({ isSelf: true, twoFactorEnabled: true }).twoFactor, false);
});

test("invite validation mirrors the server", () => {
  const ok = { fullName: "Ada Obi", email: "ada@x.com", role: "hr" };
  assert.equal(validateInvite(ok), "");
  assert.match(validateInvite({ ...ok, fullName: " " }), /full name/);
  assert.match(validateInvite({ ...ok, fullName: "x".repeat(101) }), /100/);
  assert.match(validateInvite({ ...ok, email: "" }), /email/);
  assert.match(validateInvite({ ...ok, email: "nope" }), /valid email/);
  assert.match(validateInvite({ ...ok, role: "" }), /role/);
  assert.match(validateInvite({ ...ok, role: "employee" }), /role/);
  assert.match(validateInvite({}), /full name/);
});

test("a permission name that is an object property (constructor, __proto__) is never allowed", () => {
  for (const name of ["constructor", "__proto__", "toString"]) {
    assert.equal(can({ role: "admin" }, name), false, name);
    assert.equal(can({ role: "admin", permissions: { view: true } }, name), false, `${name} with server permissions`);
  }
});
