import test from "node:test";
import assert from "node:assert/strict";
import { changeRows, changesText, formatValue, fieldLabel, actionLabel, actionTone, filterOptionsFromMeta, auditToCsv, roleLabel } from "./audit.js";
import { parseListState, activeChips, filterParams } from "./listState.js";
import { auditLogList } from "./listConfigs.js";

test("values are shown as readable text, never [object Object]", () => {
  assert.equal(formatValue(null), "(empty)");
  assert.equal(formatValue(""), "(empty)");
  assert.equal(formatValue(true), "Yes");
  assert.equal(formatValue(false), "No");
  assert.equal(formatValue(2500), "2,500");
  assert.equal(formatValue(["0-100 @ 10%", "100-up @ 20%"]), "0-100 @ 10%; 100-up @ 20%");
  assert.equal(formatValue([]), "(none)");
  assert.equal(formatValue({ a: 1 }), '{"a":1}');
  assert.equal(formatValue("2026-03-01"), "2026-03-01");
});

test("changes become rows: changed, set (create) and removed (delete)", () => {
  const rows = changeRows({ phone: { from: null, to: "0801" }, firstName: { to: "Ada" }, lastName: { from: "Obi" }, junk: "x" });
  assert.deepEqual(rows.map((r) => [r.label, r.kind, r.from, r.to]), [
    ["Phone", "changed", "(empty)", "0801"],
    ["First name", "set", null, "Ada"],
    ["Last name", "removed", "Obi", null],
  ]);
  assert.deepEqual(changeRows(null), []);
  assert.equal(fieldLabel("baseSalary"), "Salary");
  assert.equal(fieldLabel("someNewField"), "Some New Field");
});

test("changes as one line of text (CSV)", () => {
  assert.equal(changesText({ newSalary: { from: 2000, to: 2500 }, reason: { to: "Promotion" } }), "New salary: 2,000 -> 2,500; Reason: Promotion");
  assert.equal(changesText(null), "");
});

test("labels and tones, with a readable fallback for actions the page does not know yet", () => {
  const actions = [{ value: "employee.update", label: "Edited employee", group: "Employees" }];
  assert.equal(actionLabel("employee.update", actions), "Edited employee");
  assert.equal(actionLabel("widget.explode", actions), "Widget explode");
  assert.equal(actionTone("employee.delete"), "danger");
  assert.equal(actionTone("auth.login_failed"), "danger");
  assert.equal(actionTone("payroll_run.lock"), "success");
  assert.equal(actionTone("user.invite"), "success");
  assert.equal(actionTone("user.deactivate"), "danger");
  assert.equal(actionTone("user.reactivate"), "success");
  assert.equal(actionTone("user.role_change"), "neutral");
  assert.equal(actionTone("employee.update"), "neutral");
  assert.equal(roleLabel("viewer"), "Viewer");
  assert.equal(roleLabel("hr"), "HR");
  assert.equal(roleLabel(null), "");
});

test("filter options come from the server's meta", () => {
  const meta = {
    actions: [{ value: "salary.add", label: "Added salary change", group: "Salaries" }],
    entityTypes: [{ value: "salary", label: "Salary" }],
    actors: [{ email: "boss@x.com", role: "admin" }, { email: "who@x.com", role: null }],
  };
  const o = filterOptionsFromMeta(meta);
  assert.deepEqual(o.action, [{ value: "salary.add", label: "Salaries: Added salary change" }]);
  assert.deepEqual(o.actor.map((a) => a.label), ["boss@x.com (administrator)", "who@x.com"]);
  assert.deepEqual(filterOptionsFromMeta(undefined), { actor: [], action: [], entityType: [] });
});

test("the audit list reads dates from the URL and ignores bad ones", () => {
  const ok = parseListState("?from=2026-03-01&to=2026-03-31&actor=boss&action=salary.add", auditLogList);
  assert.deepEqual(ok.filters, { actor: "boss", action: "salary.add", entityType: "all", from: "2026-03-01", to: "2026-03-31" });
  assert.deepEqual(filterParams(ok, auditLogList), { actor: "boss", action: "salary.add", from: "2026-03-01", to: "2026-03-31" });
  assert.equal(parseListState("?from=yesterday&to=2026-99-99", auditLogList).filters.from, "all");
  assert.equal(parseListState("?to=2026-99-99", auditLogList).filters.to, "all");
  assert.equal(parseListState("", auditLogList).dir, "desc");
  const chips = activeChips(ok, auditLogList, { actor: [{ value: "boss", label: "boss@x.com" }] });
  assert.deepEqual(chips.map((c) => [c.label, c.valueLabel]), [["Person", "boss@x.com"], ["Action", "salary.add"], ["From", "2026-03-01"], ["To", "2026-03-31"]]);
});

test("CSV export has a header, one row per entry and protects against spreadsheet formulas", () => {
  const meta = { actions: [{ value: "employee.update", label: "Edited employee", group: "Employees" }], entityTypes: [{ value: "employee", label: "Employee" }] };
  const csv = auditToCsv(
    [{ createdAt: "2026-03-01T09:00:00Z", actorEmail: "boss@x.com", actorRole: "admin", action: "employee.update", entityType: "employee", entityLabel: "=Ada, One", summary: "Edited Ada", changes: { phone: { from: null, to: "08" } } }],
    meta
  ).split("\r\n");
  assert.equal(csv.length, 2);
  assert.equal(csv[0], "When (UTC),Person,Role,Action,Record type,Record,What happened,Changes");
  assert.equal(csv[1], `2026-03-01T09:00:00Z,boss@x.com,Administrator,Edited employee,Employee,"'=Ada, One",Edited Ada,Phone: (empty) -> 08`);
});
