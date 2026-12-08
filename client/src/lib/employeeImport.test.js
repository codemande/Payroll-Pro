/* global Buffer */
import test from "node:test";
import assert from "node:assert/strict";
import {
  tableFromMatrix, guessMapping, missingRequired, buildRecords, sampleValues, toIsoDate, detectDateFormat, templateCsv, problemReportCsv,
  fullReportCsv, checkFileBasics, checkTable, IMPORT_COLUMNS, IMPORT_MAX_ROWS, IMPORT_MAX_BYTES,
} from "./employeeImport.js";
import { readImportFile } from "./importFile.js";

const XLSX_B64 = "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";

test("the table skips empty lines, names empty and repeated headers, and remembers file line numbers", () => {
  const t = tableFromMatrix([[null, null], ["Name", "Name", ""], ["a", "b", "c"], [null, " ", null], ["d"]]);
  assert.deepEqual(t.headers, ["Name", "Name (2)", "Column 3"]);
  assert.deepEqual(t.rows.map((r) => r.row), [3, 5], "line numbers match what the user sees in Excel");
  assert.deepEqual(t.rows[1].cells, ["d", null, null]);
  assert.deepEqual(tableFromMatrix([]), { headers: [], rows: [] });
  assert.deepEqual(tableFromMatrix("nope"), { headers: [], rows: [] });
});

test("columns are guessed from common names, each file column used once", () => {
  const m = guessMapping(["Staff ID", "Surname", "First Name", "E-mail", "Mobile", "Job Title", "Date Joined", "Salary", "Tax %", "Active", "Notes"]);
  assert.deepEqual(m, { employeeNumber: 0, lastName: 1, firstName: 2, email: 3, phone: 4, position: 5, hireDate: 6, baseSalary: 7, taxRate: 8, isActive: 9 });
  assert.deepEqual(missingRequired(m), []);
  const own = guessMapping(IMPORT_COLUMNS.map((c) => c.label));
  assert.ok(Object.values(own).every((i) => i >= 0), "the template's own headers are all recognised");
  assert.deepEqual(missingRequired(guessMapping(["Foo", "Bar"])), ["Employee number", "First name", "Last name"]);
});

test("dates: ISO, day-first, month-first, Excel serials, Date objects; unreadable stays as typed", () => {
  assert.equal(toIsoDate("2024-03-15"), "2024-03-15");
  assert.equal(toIsoDate("2024-03-15T10:00:00Z"), "2024-03-15");
  assert.equal(toIsoDate("15/03/2024", "dmy"), "2024-03-15");
  assert.equal(toIsoDate("03/15/2024", "mdy"), "2024-03-15");
  assert.equal(toIsoDate("5.3.24", "dmy"), "2024-03-05");
  assert.equal(toIsoDate("2024/3/5"), "2024-03-05");
  assert.equal(toIsoDate(new Date(Date.UTC(2024, 2, 15))), "2024-03-15");
  assert.equal(toIsoDate(45366), "2024-03-15");
  assert.equal(toIsoDate("31/02/2024", "dmy"), "31/02/2024", "impossible dates are left for the server to name");
  assert.equal(toIsoDate("last Tuesday"), "last Tuesday");
  assert.equal(toIsoDate(""), "");
  assert.equal(toIsoDate(null), "");
});

test("the date order is detected from the data when it can be", () => {
  assert.deepEqual(detectDateFormat(["15/03/2024", "01/02/2024"]), { format: "dmy", certain: true });
  assert.deepEqual(detectDateFormat(["03/15/2024", "01/02/2024"]), { format: "mdy", certain: true });
  assert.deepEqual(detectDateFormat(["01/02/2024", "03/04/2024"]), { format: "dmy", certain: false });
  assert.deepEqual(detectDateFormat(["15/03/2024", "03/15/2024"]), { format: "dmy", certain: false });
  assert.deepEqual(detectDateFormat(["2024-03-15"]), { format: "ymd", certain: true });
  assert.deepEqual(detectDateFormat([]), { format: "ymd", certain: true });
});

test("records are built from the mapping; digits typed as numbers keep being text for number and phone", () => {
  const table = tableFromMatrix([["id", "name", "tel", "when", "pay"], [1001, "Ada", 8012345678, "15/03/2024", "1,500.50"], ["x", "Bo", null, null, 20]]);
  const records = buildRecords(table, { employeeNumber: 0, firstName: 1, phone: 2, hireDate: 3, baseSalary: 4 }, { dateFormat: "dmy" });
  assert.deepEqual(records[0], { row: 2, employeeNumber: "1001", firstName: "Ada", phone: "8012345678", hireDate: "2024-03-15", baseSalary: "1,500.50" });
  assert.deepEqual(records[1], { row: 3, employeeNumber: "x", firstName: "Bo", phone: "", hireDate: "", baseSalary: 20 });
  assert.equal("lastName" in records[0], false, "unmapped columns are not sent at all (so an update never clears them)");
  assert.deepEqual(sampleValues(table, 1, 1), ["Ada"]);
  assert.deepEqual(sampleValues(table, -1), []);
});

test("template: header row plus two example rows, and it maps back to every column", () => {
  const lines = templateCsv().split("\r\n");
  assert.equal(lines.length, 3);
  assert.equal(lines[0], IMPORT_COLUMNS.map((c) => c.label).join(","));
  assert.match(lines[1], /^EMP-2001,Ngozi,Eze,/);
});

test("reports: problem rows carry the values, formulas are neutralised", () => {
  const rows = [
    { row: 2, label: "A", status: "create", result: "created", errors: [], warnings: [] },
    { row: 3, label: "B", status: "error", result: "error", errors: ["Email is not a valid email address", "Position \"X\" does not exist"], warnings: [] },
  ];
  const records = [{ row: 2, employeeNumber: "1", firstName: "A" }, { row: 3, employeeNumber: "2", firstName: "=HYPERLINK(\"x\")", email: "bad" }];
  const { csv, count } = problemReportCsv(rows, records);
  assert.equal(count, 1);
  const lines = csv.split("\r\n");
  assert.equal(lines.length, 2);
  assert.match(lines[1], /^3,"Email is not a valid email address; Position ""X"" does not exist",2,"'=HYPERLINK/);
  assert.match(fullReportCsv(rows, records), /Added/);
});

test("file checks: type, size, row limit", () => {
  assert.match(checkFileBasics(null), /Choose a file/);
  assert.match(checkFileBasics({ name: "a.xls", size: 10 }), /\.xlsx/);
  assert.match(checkFileBasics({ name: "a.pdf", size: 10 }), /\.csv or \.xlsx/);
  assert.match(checkFileBasics({ name: "a.csv", size: 0 }), /empty/);
  assert.match(checkFileBasics({ name: "a.csv", size: IMPORT_MAX_BYTES + 1 }), /too large/);
  assert.equal(checkFileBasics({ name: "A.CSV", size: 100 }), "");
  assert.match(checkTable({ headers: [], rows: [] }), /no data/);
  assert.match(checkTable({ headers: ["a"], rows: [] }), /no employee rows/);
  assert.match(checkTable({ headers: ["a"], rows: new Array(IMPORT_MAX_ROWS + 1).fill({}) }), /limit is 1000/);
  assert.equal(checkTable({ headers: ["a"], rows: [{}] }), "");
});

test("reads CSV (comma, semicolon, BOM, quotes) with the real parser", async () => {
  const file = new File(["﻿Staff ID;First name;Notes\r\nE1;Ada;\"likes; semicolons\"\r\n\r\nE2;Bo;\r\n"], "staff.csv");
  const { sheets } = await readImportFile(file);
  assert.equal(sheets.length, 1);
  assert.deepEqual(sheets[0].matrix, [["Staff ID", "First name", "Notes"], ["E1", "Ada", "likes; semicolons"], ["E2", "Bo", ""]]);
});

test("reads a real .xlsx file: sheets, dates as dates, numbers as numbers", async () => {
  const bytes = Uint8Array.from(Buffer.from(XLSX_B64, "base64"));
  const { sheets } = await readImportFile(new File([bytes], "staff.xlsx"));
  assert.deepEqual(sheets.map((s) => s.name), ["Staff", "Other"]);
  const table = tableFromMatrix(sheets[0].matrix);
  assert.equal(table.rows.length, 2, "the empty line in the middle is skipped");
  assert.equal(table.rows[1].row, 4);
  const records = buildRecords(table, guessMapping(table.headers));
  assert.equal(records[0].hireDate, "2024-03-15");
  assert.equal(records[0].phone, "8012345678");
  assert.equal(records[1].baseSalary, "120,000.50");
  assert.equal(records[1].email, "");
});

test("unreadable files give a plain message", async () => {
  await assert.rejects(readImportFile(new File(["not a zip"], "bad.xlsx")), /could not be read/);
  await assert.rejects(readImportFile(new File(["x"], "old.xls")), /\.xlsx/);
});
