import test from "node:test";
import assert from "node:assert/strict";
import { shiftMonth, fmtRange, weekdaysBetween, validateLeaveRequest, validateLeaveType, balanceText, payImpactText, currentMonth } from "./leave.js";

test("months shift across year ends", () => {
  assert.equal(shiftMonth("2026-12", 1), "2027-01");
  assert.equal(shiftMonth("2026-01", -1), "2025-12");
  assert.equal(currentMonth(new Date(Date.UTC(2026, 5, 20))), "2026-06");
});

test("date ranges read naturally", () => {
  assert.equal(fmtRange("2026-03-05", "2026-03-05"), "5 Mar 2026");
  assert.equal(fmtRange("2026-03-05", "2026-03-09"), "5 Mar - 9 Mar 2026");
  assert.equal(fmtRange("2026-12-29", "2027-01-02"), "29 Dec 2026 - 2 Jan 2027");
});

test("weekdays skip Saturday and Sunday", () => {
  assert.equal(weekdaysBetween("2026-03-02", "2026-03-08"), 5);
  assert.equal(weekdaysBetween("2026-03-07", "2026-03-08"), 0);
  assert.equal(weekdaysBetween("2026-03-09", "2026-03-02"), 0);
});

const ok = { employeeId: "e", leaveTypeId: "t", startDate: "2026-03-02", endDate: "2026-03-04", reason: "" };

test("leave request form rules mirror the server", () => {
  assert.equal(validateLeaveRequest(ok), "");
  assert.match(validateLeaveRequest({ ...ok, employeeId: "" }), /Employee is required/);
  assert.match(validateLeaveRequest({ ...ok, leaveTypeId: "" }), /Leave type is required/);
  assert.match(validateLeaveRequest({ ...ok, startDate: "" }), /Start date is required/);
  assert.match(validateLeaveRequest({ ...ok, startDate: "2026-02-31" }), /not a valid date/);
  assert.match(validateLeaveRequest({ ...ok, endDate: "2026-03-01" }), /before the start date/);
  assert.match(validateLeaveRequest({ ...ok, startDate: "2026-03-07", endDate: "2026-03-08" }), /no working days/);
  assert.match(validateLeaveRequest({ ...ok, reason: "x".repeat(501) }), /at most 500/);
});

test("leave type form rules", () => {
  assert.equal(validateLeaveType({ name: "Study", defaultDays: "" }), "");
  assert.equal(validateLeaveType({ name: "Study", defaultDays: "10" }), "");
  assert.match(validateLeaveType({ name: " " }), /Name is required/);
  assert.match(validateLeaveType({ name: "x", defaultDays: "2.5" }), /whole number/);
  assert.match(validateLeaveType({ name: "x", defaultDays: "-1" }), /between 0 and 366/);
  assert.match(validateLeaveType({ name: "x", defaultDays: "abc" }), /must be a number/);
});

test("balance and pay impact texts", () => {
  assert.equal(balanceText({ allowance: 20, used: 5, pending: 2, remaining: 13 }), "13 of 20 left");
  assert.equal(balanceText({ allowance: null, used: 5, pending: 0, remaining: null }), "No limit");
  assert.equal(payImpactText({ absentDays: 2, unpaidLeaveDays: 1 }), "2 absent, 1 unpaid leave");
  assert.equal(payImpactText({ absentDays: 0, unpaidLeaveDays: 0 }), "");
});
