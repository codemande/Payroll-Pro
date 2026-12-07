import test from "node:test";
import assert from "node:assert/strict";
import { validate } from "./validators.js";
import {
  registerSchema, loginSchema, employeeSchema, positionSchema,
  deductionTypeSchema, employeeDeductionSchema, salaryHistorySchema,
} from "./schemas.js";

const ok = (body, schema, opts) => {
  const r = validate(body, schema, opts);
  assert.equal(r.error, undefined, r.error);
  return r.value;
};
const bad = (body, schema, message, opts) => {
  const r = validate(body, schema, opts);
  assert.ok(r.error, `expected an error for ${JSON.stringify(body)}`);
  if (message) assert.match(r.error, message);
};

const UUID = "123e4567-e89b-12d3-a456-426614174000";
const emp = { employeeNumber: "E1", firstName: "Ann", lastName: "Lee" };

test("body must be an object", () => {
  for (const b of [null, "x", 5, [], undefined]) bad(b, positionSchema, /JSON object/);
});

test("employee: required fields, trimming, unknown fields dropped", () => {
  const v = ok({ ...emp, employeeNumber: "  E1  ", isAdmin: true }, employeeSchema);
  assert.equal(v.employeeNumber, "E1");
  assert.equal(v.isAdmin, undefined);
  bad({ ...emp, firstName: "  " }, employeeSchema, /First name is required/);
  bad({ firstName: "A", lastName: "B" }, employeeSchema, /Employee number is required/);
});

test("employee: lengths, email, money and percentage rules", () => {
  bad({ ...emp, firstName: "x".repeat(101) }, employeeSchema, /at most 100/);
  bad({ ...emp, email: "nope" }, employeeSchema, /valid email/);
  ok({ ...emp, email: "a@b.co" }, employeeSchema);
  bad({ ...emp, baseSalary: -1 }, employeeSchema, /0 or more/);
  bad({ ...emp, baseSalary: "abc" }, employeeSchema, /must be a number/);
  bad({ ...emp, baseSalary: 1e15 }, employeeSchema, /or less/);
  bad({ ...emp, baseSalary: 10.999 }, employeeSchema, /decimal places/);
  bad({ ...emp, baseSalary: true }, employeeSchema, /must be a number/);
  assert.equal(ok({ ...emp, baseSalary: "1500.50" }, employeeSchema).baseSalary, 1500.5);
  bad({ ...emp, taxRate: 101 }, employeeSchema, /100 or less/);
  bad({ ...emp, taxRate: -0.5 }, employeeSchema, /0 or more/);
  ok({ ...emp, taxRate: 0 }, employeeSchema);
});

test("employee: dates, position id, active flag", () => {
  ok({ ...emp, hireDate: "2026-06-01" }, employeeSchema);
  ok({ ...emp, hireDate: "2026-06-01T10:30:00Z" }, employeeSchema);
  for (const d of ["06/01/2026", "2026-13-01", "2026-02-31", "1800-01-01", "banana", 20260601]) {
    bad({ ...emp, hireDate: d }, employeeSchema, /date/);
  }
  bad({ ...emp, position: "not-a-uuid" }, employeeSchema, /Position is not valid/);
  assert.equal(ok({ ...emp, position: UUID }, employeeSchema).position, UUID);
  assert.equal(ok({ ...emp, position: "" }, employeeSchema).position, null); // clears the position
  bad({ ...emp, isActive: "yes" }, employeeSchema, /true or false/);
});

test("partial updates only check the fields that are present", () => {
  assert.deepEqual(ok({}, employeeSchema, { partial: true }), {});
  assert.equal(ok({ firstName: "Bo" }, employeeSchema, { partial: true }).firstName, "Bo");
  bad({ firstName: "" }, employeeSchema, /First name is required/, { partial: true });
  assert.equal(ok({ email: "" }, employeeSchema, { partial: true }).email, null); // clearing email is allowed
});

test("empty values on non-nullable fields are ignored, not nulled", () => {
  const v = ok({ ...emp, isActive: null, baseSalary: "", hireDate: "", department: "" }, employeeSchema);
  assert.equal("isActive" in v, false);
  assert.equal("baseSalary" in v, false);
  assert.equal("hireDate" in v, false);
});

test("position", () => {
  assert.equal(ok({ title: " Dev " }, positionSchema).title, "Dev");
  bad({}, positionSchema, /Title is required/);
  bad({ title: "x".repeat(101) }, positionSchema, /at most 100/);
  bad({ title: "Dev", department: 5 }, positionSchema, /must be text/);
});

test("deduction type", () => {
  ok({ name: "Pension", defaultPercentage: 7.5 }, deductionTypeSchema);
  bad({ name: "Pension", defaultPercentage: 150 }, deductionTypeSchema, /100 or less/);
  bad({ name: "Pension", description: "x".repeat(501) }, deductionTypeSchema, /at most 500/);
  bad({ name: "" }, deductionTypeSchema, /Name is required/);
});

test("employee deduction", () => {
  const base = { deductionType: UUID, percentage: 5 };
  ok(base, employeeDeductionSchema);
  bad({ percentage: 5 }, employeeDeductionSchema, /Deduction type is required/);
  bad({ deductionType: "x", percentage: 5 }, employeeDeductionSchema, /not valid/);
  bad({ deductionType: UUID }, employeeDeductionSchema, /Percentage is required/);
  bad({ ...base, percentage: 100.01 }, employeeDeductionSchema, /100 or less/);
  bad({ ...base, startDate: "2026-1-1" }, employeeDeductionSchema, /Start date/);
  assert.equal(ok({ ...base, endDate: null }, employeeDeductionSchema).endDate, null);
});

test("salary history", () => {
  ok({ newSalary: 0 }, salaryHistorySchema);
  bad({}, salaryHistorySchema, /New salary is required/);
  bad({ newSalary: -5 }, salaryHistorySchema, /0 or more/);
  bad({ newSalary: 100, effectiveDate: "soon" }, salaryHistorySchema, /Effective date/);
  bad({ newSalary: 100, reason: "x".repeat(501) }, salaryHistorySchema, /at most 500/);
});

test("register and login", () => {
  ok({ email: "a@b.co", password: "12345678", fullName: "Ann" }, registerSchema);
  bad({ email: "a@b.co", password: "short", fullName: "Ann" }, registerSchema, /at least 8/);
  bad({ email: "a@b.co", password: "x".repeat(73), fullName: "Ann" }, registerSchema, /at most 72/);
  bad({ email: "nope", password: "12345678", fullName: "Ann" }, registerSchema, /valid email/);
  bad({ email: "a@b.co", password: "12345678" }, registerSchema, /Full name is required/);
  bad({ email: "a@b.co", password: "12345678", fullName: ["x"] }, registerSchema, /must be text/);
  assert.equal(ok({ email: "a@b.co", password: " 12345678 ", fullName: "A" }, registerSchema).password, " 12345678 ");
  bad({ email: "a@b.co" }, loginSchema, /Password is required/);
  bad({ email: {}, password: "x" }, loginSchema, /must be text/);
});
