import test from "node:test";
import assert from "node:assert/strict";
import { homePathFor, validateNewPassword, validatePhone, monthTitle, headlineBalance, canCancel, runForPdf, payImpactDays, PORTAL_NAV } from "./portal.js";

test("homePathFor sends employees to the portal and everyone else to the admin app", () => {
  assert.equal(homePathFor({ role: "employee" }), "/portal");
  assert.equal(homePathFor({ role: "admin" }), "/");
  assert.equal(homePathFor({ role: "viewer" }), "/");
  assert.equal(homePathFor(null), "/");
});

test("the portal nav only has portal paths", () => {
  assert.ok(PORTAL_NAV.every((n) => n.path.startsWith("/portal")));
  assert.deepEqual(PORTAL_NAV.map((n) => n.label), ["Overview", "My payslips", "My leave", "My attendance", "My profile"]);
});

test("validateNewPassword mirrors the server rules", () => {
  const ok = { currentPassword: "old-pass-1", newPassword: "new-pass-22", confirmPassword: "new-pass-22" };
  assert.equal(validateNewPassword(ok), "");
  assert.match(validateNewPassword({ ...ok, currentPassword: "" }), /current password/);
  assert.match(validateNewPassword({ ...ok, newPassword: "", confirmPassword: "" }), /new password/i);
  assert.match(validateNewPassword({ ...ok, newPassword: "short", confirmPassword: "short" }), /at least 8/);
  assert.match(validateNewPassword({ ...ok, newPassword: "x".repeat(73), confirmPassword: "x".repeat(73) }), /at most 72/);
  assert.match(validateNewPassword({ ...ok, newPassword: "old-pass-1", confirmPassword: "old-pass-1" }), /different/);
  assert.match(validateNewPassword({ ...ok, confirmPassword: "nope-nope-1" }), /do not match/);
});

test("validatePhone accepts real numbers, empty, and rejects junk", () => {
  for (const good of ["", "  ", "08012345678", "+234 801 234 5678", "(0801) 234-5678", "0801.234.5678"]) assert.equal(validatePhone(good), "", good);
  for (const bad of ["abc", "123", "08012345678x", "+++12345678", "9".repeat(31), "12 34"]) assert.notEqual(validatePhone(bad), "", bad);
});

test("monthTitle formats a YYYY-MM period", () => {
  assert.equal(monthTitle("2026-03"), "March 2026");
  assert.equal(monthTitle("2026-12"), "December 2026");
});

test("headlineBalance prefers a leave type with a limit", () => {
  const unlimited = { leaveType: { name: "Unpaid" }, allowance: null };
  const annual = { leaveType: { name: "Annual" }, allowance: 20, remaining: 12 };
  assert.equal(headlineBalance([unlimited, annual]), annual);
  assert.equal(headlineBalance([unlimited]), unlimited);
  assert.equal(headlineBalance([]), null);
});

test("only pending requests can be cancelled", () => {
  assert.equal(canCancel({ status: "pending" }), true);
  for (const status of ["approved", "rejected"]) assert.equal(canCancel({ status }), false);
  assert.equal(canCancel(undefined), false);
});

test("runForPdf and payImpactDays", () => {
  assert.deepEqual(runForPdf({ run: { period: "2026-01", status: "locked", lockedAt: "x", extra: 1 } }), { period: "2026-01", status: "locked", lockedAt: "x" });
  assert.equal(payImpactDays({ absentDays: 2, unpaidLeaveDays: 1 }), 3);
  assert.equal(payImpactDays(undefined), 0);
});
