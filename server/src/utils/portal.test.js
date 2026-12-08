import test from "node:test";
import assert from "node:assert/strict";
import { generateTempPassword, payslipSummary, payslipDetail, publicAccount } from "./portal.js";

test("a temporary password is XXXX-XXXX-XXXX with no look-alike characters, and never repeats", () => {
  const seen = new Set();
  for (let i = 0; i < 300; i++) {
    const p = generateTempPassword();
    assert.match(p, /^[A-HJ-NP-Za-km-z2-9]{4}-[A-HJ-NP-Za-km-z2-9]{4}-[A-HJ-NP-Za-km-z2-9]{4}$/);
    seen.add(p);
  }
  assert.equal(seen.size, 300);
});

test("a temporary password is long enough to pass the app's own password rule (8+ characters)", () => {
  assert.ok(generateTempPassword().length >= 8);
});

const RUN = { period: "2026-03", lockedAt: "2026-04-01T09:00:00Z", status: "locked", totals: { net: 999999 }, employeeCount: 250, createdBy: "boss@acme.com" };
const LINE = {
  employeeNumber: "EMP-1", employeeName: "Ada One", positionTitle: "Cashier", department: "Retail", hireDate: "2020-01-01", taxRate: 10,
  gross: 3000, workingDays: 22, unpaidLeaveDays: 0, absentDays: 0, dailyRate: 136.36, attendanceDeduction: undefined, tax: 300, taxDetail: { method: "employee_rate" },
  deductions: [], totalDeductions: 0, employerContributions: [], employerTotal: 0, net: 2700,
};

test("the list summary of a payslip shows only that employee's own figures, never the company totals", () => {
  const s = payslipSummary({ run: RUN, line: LINE });
  assert.deepEqual(s, { period: "2026-03", lockedAt: "2026-04-01T09:00:00Z", gross: 3000, tax: 300, totalDeductions: 0, attendanceDeduction: 0, net: 2700 });
  const text = JSON.stringify(s);
  for (const secret of ["999999", "250", "boss@acme.com", "totals", "createdBy"]) assert.ok(!text.includes(secret), secret);
});

test("the full payslip is marked locked and carries the stored line, without run-level totals", () => {
  const d = payslipDetail({ run: RUN, line: LINE });
  assert.deepEqual(d.run, { period: "2026-03", status: "locked", lockedAt: "2026-04-01T09:00:00Z" });
  assert.equal(d.line.employeeName, "Ada One");
  assert.equal(d.line.net, 2700);
  assert.equal(d.line.period, "2026-03");
  assert.ok(!("totals" in d.run));
  assert.ok(!JSON.stringify(d).includes("boss@acme.com"));
});

test("the public view of a portal account leaves out the user id and anything internal", () => {
  const account = { id: "a1", userId: "u1", employeeId: "e1", isActive: true, mustChangePassword: false, isDemo: false, lastLoginAt: null, createdAt: "2026-01-01", passwordChangedAt: "x" };
  assert.deepEqual(publicAccount(account, "ada@acme.com"), { id: "a1", email: "ada@acme.com", isActive: true, mustChangePassword: false, isDemo: false, lastLoginAt: null, createdAt: "2026-01-01" });
  assert.equal(publicAccount(null, "x"), null);
  assert.equal(publicAccount(account).email, null);
});
