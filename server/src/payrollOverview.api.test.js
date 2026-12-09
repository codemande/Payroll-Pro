// Endpoint test for GET /api/payroll/overview with data: Supabase is replaced by an in-memory fake.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";

process.env.NODE_ENV = "test";
process.env.SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_test";
process.env.JWT_SECRET = "test-secret";

const VIEWER_ID = "11111111-1111-1111-1111-111111111111";
const thisMonth = new Date().toISOString().slice(0, 7);
const POSITION = { id: "aaaaaaaa-0000-0000-0000-000000000001", title: "Cashier", department: "Retail" };
const employee = (id, o) => ({
  id, employee_number: id, first_name: "A", last_name: "B", position_id: POSITION.id, position: POSITION,
  hire_date: "2020-01-01T00:00:00Z", is_active: true, base_salary: 1000, tax_rate: 10, ...o,
});
const TABLES = {
  roles: [{ role: "viewer", id: "r", company_id: "c0c0c0c0-0000-4000-8000-000000000001" }],
  companies: [{ id: "c0c0c0c0-0000-4000-8000-000000000001", name: "Company 1", currency: "USD", locale: "en-US", is_active: true }],
  employees: [employee("e1", {}), employee("e2", { base_salary: 3000 }), employee("e3", { is_active: false })],
  employee_deductions: [
    {
      id: "d1", employee_id: "e1", deduction_type_id: "t1", percentage: 5, start_date: "2020-01-01T00:00:00Z",
      end_date: null, is_active: true, deduction_type: { id: "t1", name: "Pension" },
    },
  ],
  salary_history: [],
};

const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = String(input?.url ?? input);
  if (!url.startsWith("https://test.supabase.co/")) return realFetch(input, init);
  const table = /\/rest\/v1\/([a-z_]+)/.exec(url)?.[1];
  const rows = TABLES[table] ?? [];
  return new Response(JSON.stringify(rows), { status: 200, headers: { "Content-Type": "application/json" } });
};

let server, base;
before(async () => {
  const { default: app } = await import("./app.js");
  await new Promise((r) => (server = app.listen(0, r)));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  globalThis.fetch = realFetch;
  server.close();
});

test("overview returns the three chart datasets from stored data", async () => {
  const cookie = `token=${jwt.sign({ id: VIEWER_ID }, process.env.JWT_SECRET)}`;
  const res = await fetch(`${base}/api/payroll/overview`, { headers: { Cookie: cookie } });
  assert.equal(res.status, 200);
  const out = await res.json();

  const current = out.months.at(-1);
  assert.equal(current.period, thisMonth);
  assert.equal(current.headcount, 2); // the inactive employee is left out
  assert.equal(current.gross, 4000);
  assert.equal(current.tax, 400);
  assert.equal(current.deductions, 50);
  assert.equal(current.net, 3550);

  assert.deepEqual(out.headcountByPosition, [{ position: "Cashier", department: "Retail", count: 2 }]);
  assert.deepEqual(out.deductionsBreakdown.items, [{ name: "Pension", amount: 50, employees: 1 }]);
  assert.equal(out.deductionsBreakdown.total, 50);
});
