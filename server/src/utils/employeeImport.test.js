import test from "node:test";
import assert from "node:assert/strict";
import { planImport, parseImportRequest, publicRow, pool, IMPORT_MAX_ROWS } from "./employeeImport.js";

const POS = { id: "aaaaaaaa-0000-0000-0000-000000000001", title: "Cashier", department: "Retail" };
const ada = { id: "e1", employeeNumber: "EMP-1", firstName: "Ada", lastName: "One", email: "ada@x.com", phone: "123", position: POS, hireDate: "2020-01-01T00:00:00Z", isActive: true, baseSalary: 2000, taxRate: 10 };
const bayo = { id: "e2", employeeNumber: "EMP-2", firstName: "Bayo", lastName: "Two", email: null, phone: null, position: null, hireDate: "2021-05-05T00:00:00Z", isActive: true, baseSalary: 1500, taxRate: 5 };

const plan = (rows, { employees = [ada, bayo], onExisting = "skip" } = {}) => planImport({ rows, employees, positions: [POS], options: { onExisting } });
const good = { employeeNumber: "EMP-9", firstName: "Chi", lastName: "Nine", email: "chi@x.com", position: "cashier", hireDate: "2024-03-15", baseSalary: "1,500.50", taxRate: "7.5%" };

test("a good row becomes a create with cleaned values", () => {
  const { rows, counts } = plan([good]);
  assert.equal(rows[0].status, "create");
  assert.equal(rows[0].clean.baseSalary, 1500.5);
  assert.equal(rows[0].clean.taxRate, 7.5);
  assert.equal(rows[0].clean.position, POS.id, "position is matched by title, not case sensitive");
  assert.deepEqual(counts, { total: 1, create: 1, update: 0, skip: 0, error: 0 });
  assert.equal(rows[0].row, 2, "row 1 is the header");
});

test("missing optional values give warnings, not errors", () => {
  const { rows } = plan([{ employeeNumber: "N1", firstName: "A", lastName: "B" }]);
  assert.equal(rows[0].status, "create");
  assert.equal(rows[0].warnings.length, 2);
});

test("every problem on a row is listed", () => {
  const { rows } = plan([{ employeeNumber: "", firstName: "", lastName: "X", email: "nope", baseSalary: "abc", taxRate: 150, hireDate: "2024-02-31", position: "Pilot", isActive: "maybe" }]);
  const e = rows[0].errors.join(" | ");
  assert.equal(rows[0].status, "error");
  for (const part of ["Employee number is required", "First name is required", "Email is not a valid", "Base salary must be a number", "Tax rate must be 100 or less", "Hire date is not a valid date", 'Position "Pilot" does not exist', "Active status must be"]) {
    assert.match(e, new RegExp(part), part);
  }
});

test("a salary with a decimal comma is rejected rather than misread", () => {
  assert.equal(plan([{ ...good, baseSalary: "1,5" }]).rows[0].status, "error");
  assert.equal(plan([{ ...good, baseSalary: -5 }]).rows[0].status, "error");
  assert.equal(plan([{ ...good, baseSalary: 10.123 }]).rows[0].status, "error");
});

test("duplicates inside the file: the first row wins, later ones are flagged", () => {
  const { rows } = plan([good, { ...good, firstName: "Again" }, { ...good, employeeNumber: "EMP-10", email: "CHI@x.com" }]);
  assert.deepEqual(rows.map((r) => r.status), ["create", "error", "error"]);
  assert.match(rows[1].errors[0], /Employee number EMP-9 is also used on row 2/);
  assert.match(rows[2].errors[0], /Email CHI@x.com is also used on row 2/);
});

test("existing employees are skipped by default and matched by employee number, then email", () => {
  const { rows } = plan([{ ...good, employeeNumber: "emp-1", email: "other@x.com" }, { ...good, employeeNumber: "NEW-1", email: "ADA@x.com" }]);
  assert.equal(rows[0].status, "skip");
  assert.equal(rows[0].matchedBy, "employeeNumber");
  assert.equal(rows[1].matchedBy, "email");
  assert.match(rows[0].warnings[0], /left unchanged/);
});

test("update mode: lists what changes, ignores empty cells, never changes the employee number", () => {
  const { rows } = plan([{ employeeNumber: "EMP-1", firstName: "Ada", lastName: "Okoro", phone: "", baseSalary: 2500, position: "Cashier" }], { onExisting: "update" });
  assert.equal(rows[0].status, "update");
  assert.deepEqual(rows[0].changes.map((c) => c.field), ["lastName", "baseSalary"]);

  const byEmail = plan([{ employeeNumber: "NEW-1", firstName: "Ada", lastName: "One", email: "ada@x.com", phone: "999" }], { onExisting: "update" }).rows[0];
  assert.equal(byEmail.status, "update");
  assert.match(byEmail.warnings[0], /employee number stays EMP-1/);
});

test("update with nothing different is a skip", () => {
  const { rows } = plan([{ employeeNumber: "EMP-1", firstName: "Ada", lastName: "One", email: "ada@x.com", baseSalary: 2000, taxRate: 10, hireDate: "2020-01-01" }], { onExisting: "update" });
  assert.equal(rows[0].status, "skip");
});

test("a number and an email that point at different employees is an error; two rows for one employee is an error", () => {
  const { rows } = plan([{ ...good, employeeNumber: "EMP-1", email: "ada@x.com" }, { ...good, employeeNumber: "EMP-2", email: "ada@x.com" }], { onExisting: "update" });
  assert.equal(rows[0].status, "update");
  assert.equal(rows[1].status, "error");
  const clash = plan([{ ...good, employeeNumber: "EMP-2", email: "ada@x.com" }], { onExisting: "update" }).rows[0];
  assert.equal(clash.status, "error");
  assert.match(clash.errors[0], /belongs to Bayo Two/);
  const twice = plan([{ ...good, employeeNumber: "EMP-1", email: "a1@x.com" }, { ...good, employeeNumber: "ZZ", email: "ada@x.com" }], { onExisting: "update" }).rows;
  assert.match(twice[1].errors.join(), /Row 2 already refers to the same employee/);
});

test("cells that are the wrong kind are rejected and over-long text is refused", () => {
  const { rows } = plan([{ ...good, firstName: { a: 1 } }, { ...good, employeeNumber: "L", lastName: "x".repeat(600) }, "not an object", null]);
  assert.deepEqual(rows.map((r) => r.status), ["error", "error", "error", "error"]);
});

test("request checks: row limit, options, file name", () => {
  assert.match(parseImportRequest(null).error, /JSON object/);
  assert.match(parseImportRequest({ rows: "x" }).error, /rows must be a list/);
  assert.match(parseImportRequest({ rows: [] }).error, /no employee rows/);
  assert.match(parseImportRequest({ rows: new Array(IMPORT_MAX_ROWS + 1).fill({}) }).error, /at most 1000 rows/);
  assert.match(parseImportRequest({ rows: [{}], options: { onExisting: "delete" } }).error, /onExisting/);
  assert.match(parseImportRequest({ rows: [{}], options: { onError: "ignore" } }).error, /onError/);
  const ok = parseImportRequest({ rows: [{}], fileName: "a\nb.csv" });
  assert.deepEqual(ok.options, { onExisting: "skip", onError: "skip" });
  assert.equal(ok.fileName, "a b.csv");
});

test("publicRow hides cleaned values and pool never rejects", async () => {
  const p = plan([good]).rows[0];
  assert.equal(publicRow(p).clean, undefined);
  const res = await pool([1, 2, 3], 2, async (n) => { if (n === 2) throw new Error("x"); return n; });
  assert.deepEqual(res.map((r) => r.value ?? "err"), [1, "err", 3]);
});
