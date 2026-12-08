import test from "node:test";
import assert from "node:assert/strict";
import { toCsv, downloadCsv } from "./csv.js";

const cols = [{ header: "Name", value: (r) => r.name }, { header: "Amount", value: (r) => r.amount }];
const csv = (rows, columns = cols) => toCsv(rows, columns).split("\r\n");

test("a header row, then one line per row, joined with Windows line endings (what Excel expects)", () => {
  assert.deepEqual(csv([{ name: "Ada", amount: 3000 }, { name: "Ben", amount: 4000.5 }]), ["Name,Amount", "Ada,3000", "Ben,4000.5"]);
  assert.deepEqual(csv([]), ["Name,Amount"]);
});

test("commas, quotes and line breaks are wrapped in quotes and quotes are doubled", () => {
  assert.deepEqual(csv([{ name: "Okafor, Ada", amount: 1 }]), ['Name,Amount', '"Okafor, Ada",1']);
  assert.deepEqual(csv([{ name: 'The "boss"', amount: 1 }]), ['Name,Amount', '"The ""boss""",1']);
  assert.equal(toCsv([{ name: "line1\nline2", amount: 1 }], cols), 'Name,Amount\r\n"line1\nline2",1');
  assert.equal(toCsv([{ name: "a\r\nb", amount: 1 }], cols), 'Name,Amount\r\n"a\r\nb",1');
});

test("text that a spreadsheet would run as a formula is neutralised (CSV injection)", () => {
  for (const evil of ["=SUM(A1:A9)", "+1+1", "-2+3", "@cmd", "\t=1", "\r=1"]) {
    const [, line] = csv([{ name: evil, amount: 1 }]);
    assert.ok(line.startsWith("'") || line.startsWith('"\'') , `${JSON.stringify(evil)} -> ${line}`);
  }
  assert.equal(csv([{ name: "=1+1", amount: 1 }])[1], "'=1+1,1");
});

test("real numbers are never touched, even negative ones; a number-like piece of text is", () => {
  assert.equal(csv([{ name: "x", amount: -250 }])[1], "x,-250");
  assert.equal(csv([{ name: "x", amount: "-250" }])[1], "x,'-250");
});

test("missing and impossible values become empty cells, not the words undefined, null or NaN", () => {
  for (const blank of [null, undefined, NaN, Infinity]) assert.equal(csv([{ name: "x", amount: blank }])[1], "x,");
  assert.equal(csv([{ name: "x", amount: 0 }])[1], "x,0");
  assert.equal(csv([{ name: "", amount: 1 }])[1], ",1");
});

test("a header is escaped like any other cell", () => {
  assert.equal(toCsv([], [{ header: "Net, after tax", value: () => "" }]), '"Net, after tax"');
});

test("downloading makes a UTF-8 file with a byte-order mark so Excel reads names like 'Zoë' correctly", async () => {
  const made = { blobs: [], clicked: null, revoked: null };
  const realDocument = globalThis.document;
  const realCreate = URL.createObjectURL;
  const realRevoke = URL.revokeObjectURL;
  globalThis.document = {
    createElement: () => ({ click() { made.clicked = { href: this.href, download: this.download }; }, remove() {} }),
    body: { appendChild() {} },
  };
  URL.createObjectURL = (blob) => (made.blobs.push(blob), "blob:fake");
  URL.revokeObjectURL = (u) => (made.revoked = u);
  try {
    downloadCsv("payroll.csv", "Name\r\nZoë");
    assert.deepEqual(made.clicked, { href: "blob:fake", download: "payroll.csv" });
    assert.equal(made.revoked, "blob:fake");
    assert.equal(made.blobs[0].type, "text/csv;charset=utf-8");
    const bytes = new Uint8Array(await made.blobs[0].arrayBuffer());
    assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf], "starts with the UTF-8 byte-order mark");
    assert.equal(new TextDecoder().decode(bytes.slice(3)), "Name\r\nZoë");
  } finally {
    globalThis.document = realDocument;
    URL.createObjectURL = realCreate;
    URL.revokeObjectURL = realRevoke;
  }
});
