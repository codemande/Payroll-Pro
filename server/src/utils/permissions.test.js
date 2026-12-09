import test from "node:test";
import assert from "node:assert/strict";
import { can, permissionsFor, STAFF_ROLES, ASSIGNABLE_ROLES, ROLE_INFO } from "./permissions.js";
import { can as clientCan, STAFF_ROLES as CLIENT_STAFF_ROLES } from "../../../client/src/lib/permissions.js";

const PERMISSIONS = ["view", "write", "editTaxRules", "lockPayroll", "viewAuditLog", "manageUsers", "emailPayslips"];

// The whole role table in one place, written out so a change to who may do what has to be a deliberate edit here too.
const TABLE = {
  admin:    { view: true,  write: true,  editTaxRules: true,  lockPayroll: true,  viewAuditLog: true,  manageUsers: true,  emailPayslips: true },
  hr:       { view: true,  write: true,  editTaxRules: false, lockPayroll: false, viewAuditLog: false, manageUsers: false, emailPayslips: true },
  viewer:   { view: true,  write: false, editTaxRules: false, lockPayroll: false, viewAuditLog: true,  manageUsers: false, emailPayslips: false },
  employee: { view: false, write: false, editTaxRules: false, lockPayroll: false, viewAuditLog: false, manageUsers: false, emailPayslips: false },
};

test("each role has exactly the permissions in the role table", () => {
  for (const [role, expected] of Object.entries(TABLE)) assert.deepEqual(permissionsFor(role), expected, role);
});

test("anything unknown has no permissions at all: missing role, made-up role, made-up permission", () => {
  for (const role of [undefined, null, "", "superuser", "ADMIN", "Admin"]) {
    for (const p of PERMISSIONS) assert.equal(can(role, p), false, `${role} ${p}`);
  }
  assert.equal(can("admin", "deleteEverything"), false);
  assert.equal(can("admin", undefined), false);
  assert.equal(can("admin", "constructor"), false);
  assert.equal(can("admin", "__proto__"), false);
});

test("the demo viewer can read but never write, and the employee has no access to the admin app", () => {
  assert.equal(can("viewer", "view"), true);
  assert.equal(can("viewer", "write"), false);
  assert.equal(can("employee", "view"), false);
});

test("staff roles are the three admin-app roles, and employees are not assignable from the Users page", () => {
  assert.deepEqual(STAFF_ROLES, ["admin", "hr", "viewer"]);
  assert.deepEqual(ASSIGNABLE_ROLES, STAFF_ROLES);
  assert.ok(!STAFF_ROLES.includes("employee"));
  for (const role of STAFF_ROLES) assert.ok(ROLE_INFO[role].label && ROLE_INFO[role].summary, role);
});

test("nobody who cannot write can do anything that changes data", () => {
  for (const role of Object.keys(TABLE)) {
    if (!can(role, "write")) for (const p of ["editTaxRules", "lockPayroll", "manageUsers"]) assert.equal(can(role, p), false, `${role} ${p}`);
  }
});

test("the browser's copy of the table (client/src/lib/permissions.js) says the same as the server's", () => {
  assert.deepEqual(CLIENT_STAFF_ROLES, STAFF_ROLES);
  for (const role of Object.keys(TABLE)) {
    for (const p of PERMISSIONS) assert.equal(clientCan({ role }, p), can(role, p), `${role} ${p}`);
  }
});

test("when the server sends its own permissions, the browser uses them over its copy", () => {
  assert.equal(clientCan({ role: "admin", permissions: { lockPayroll: false } }, "lockPayroll"), false);
  assert.equal(clientCan({ role: "viewer", permissions: { write: true } }, "write"), true);
});

test("a permission name that happens to be an object property is not a permission (no 'constructor' or '__proto__' surprises)", () => {
  for (const name of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
    assert.equal(can("admin", name), false, name);
    assert.equal(clientCan({ role: "admin" }, name), false, `client ${name}`);
    assert.equal(clientCan({ role: "admin", permissions: permissionsFor("admin") }, name), false, `client with server permissions ${name}`);
  }
});
