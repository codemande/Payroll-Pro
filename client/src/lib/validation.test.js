import test from "node:test";
import assert from "node:assert/strict";
import {
  validateEmployee, validatePosition, validateDeductionType,
  validateEmployeeDeduction, validateSalaryChange, validateRegister,
} from "./validation.js";
import { toCsv } from "./csv.js";

const emp = { employeeNumber: "E1", firstName: "Ann", lastName: "Lee", email: "", phone: "", hireDate: "2026-06-01", baseSalary: "1000", taxRate: "10" };

test("employee form", () => {
  assert.equal(validateEmployee(emp), "");
  assert.match(validateEmployee({ ...emp, employeeNumber: " " }), /Employee number is required/);
  assert.match(validateEmployee({ ...emp, email: "x" }), /valid email/);
  assert.match(validateEmployee({ ...emp, baseSalary: "-1" }), /0 or more/);
  assert.match(validateEmployee({ ...emp, baseSalary: "10.123" }), /2 decimal/);
  assert.match(validateEmployee({ ...emp, taxRate: "101" }), /100 or less/);
  assert.match(validateEmployee({ ...emp, hireDate: "2026-13-45" }), /valid date/);
  const { baseSalary, ...edit } = emp; // the edit form has no salary field
  assert.equal(baseSalary, "1000");
  assert.equal(validateEmployee(edit), "");
});

test("position and deduction type forms", () => {
  assert.equal(validatePosition({ title: "Dev", department: "" }), "");
  assert.match(validatePosition({ title: "", department: "" }), /Title is required/);
  assert.equal(validateDeductionType({ name: "Tax", description: "", defaultPercentage: "7.5" }), "");
  assert.match(validateDeductionType({ name: "Tax", defaultPercentage: "" }), /Default percentage is required/);
  assert.match(validateDeductionType({ name: "Tax", defaultPercentage: "150" }), /100 or less/);
});

test("employee deduction form", () => {
  const ok = { deductionType: "abc", percentage: "5", startDate: "2026-01-01", endDate: "" };
  assert.equal(validateEmployeeDeduction(ok), "");
  assert.match(validateEmployeeDeduction({ ...ok, deductionType: "" }), /Choose a deduction type/);
  assert.match(validateEmployeeDeduction({ ...ok, percentage: "" }), /Percentage is required/);
  assert.match(validateEmployeeDeduction({ ...ok, endDate: "2025-12-31" }), /End date cannot be before/);
});

test("salary and register forms", () => {
  assert.equal(validateSalaryChange({ newSalary: "0" }), "");
  assert.match(validateSalaryChange({ newSalary: "" }), /New salary is required/);
  assert.match(validateSalaryChange({ newSalary: "abc" }), /must be a number/);
  assert.equal(validateRegister({ fullName: "A", email: "a@b.co", password: "12345678" }), "");
  assert.match(validateRegister({ fullName: "A", email: "a@b.co", password: "123" }), /at least 8/);
  assert.match(validateRegister({ fullName: "", email: "a@b.co", password: "12345678" }), /Full name is required/);
});

test("csv escaping neutralises spreadsheet formulas but leaves numbers alone", () => {
  const csv = toCsv([{ a: "=SUM(A1)", b: -5, c: 'say "hi", ok' }], [
    { header: "A", value: (r) => r.a }, { header: "B", value: (r) => r.b }, { header: "C", value: (r) => r.c },
  ]);
  assert.equal(csv.split("\r\n")[1], `'=SUM(A1),-5,"say ""hi"", ok"`);
});
