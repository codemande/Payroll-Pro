// The fake-database demo server (demoServer.js, used by `docker compose up`) must never be able to run by accident,
// and production code must never import it. These tests pin both rules, then boot the demo server for real.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { demoBlockedReason, DEMO_FLAG } from "./demo/guard.js";
import { withHealth, HEALTH_PATH } from "./health.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.resolve(here, "..");
const repoDir = path.resolve(serverDir, "..");

// A clean environment: only what the demo server needs to start (no leftovers from the machine running the tests)
const cleanEnv = (extra = {}) => ({ PATH: process.env.PATH, HOME: process.env.HOME, ...extra });

test("the guard only allows the demo server with the explicit flag, outside production and outside hosting platforms", () => {
  assert.match(demoBlockedReason({}), new RegExp(DEMO_FLAG));
  assert.match(demoBlockedReason({ [DEMO_FLAG]: "1" }), new RegExp(DEMO_FLAG), "only the exact value true counts");
  assert.match(demoBlockedReason({ [DEMO_FLAG]: "yes" }), new RegExp(DEMO_FLAG));
  assert.equal(demoBlockedReason({ [DEMO_FLAG]: "true" }), null);
  assert.equal(demoBlockedReason({ [DEMO_FLAG]: "true", NODE_ENV: "development" }), null);
  assert.match(demoBlockedReason({ [DEMO_FLAG]: "true", NODE_ENV: "production" }), /production/);
  assert.match(demoBlockedReason({ [DEMO_FLAG]: "true", RENDER: "true" }), /RENDER/);
  assert.match(demoBlockedReason({ [DEMO_FLAG]: "true", VERCEL: "1" }), /VERCEL/);
});

test("demoServer.js exits with an explanation unless it is explicitly allowed", () => {
  const run = (env) => spawnSync(process.execPath, [path.join(here, "demoServer.js")], { cwd: serverDir, env: cleanEnv(env), encoding: "utf8", timeout: 20000 });
  for (const env of [{}, { [DEMO_FLAG]: "false" }, { [DEMO_FLAG]: "true", NODE_ENV: "production" }, { [DEMO_FLAG]: "true", RENDER: "true" }]) {
    const r = run(env);
    assert.equal(r.status, 1, JSON.stringify(env));
    assert.match(r.stderr, /demo server/i);
    assert.doesNotMatch(r.stdout, /listening/);
  }
});

test("no production file imports the demo server or the fake database", () => {
  const allowed = (file) => /(^|\/)(demoServer\.js|demoServer\.test\.js)$/.test(file) || file.includes("/demo/") || file.includes("/testSupport/") || /\.test\.js$/.test(file);
  const walk = (dir) => readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? (name === "node_modules" ? [] : walk(full)) : full.endsWith(".js") ? [full] : [];
  });
  const offenders = [...walk(path.join(serverDir, "src")), ...walk(path.join(serverDir, "scripts"))]
    .map((f) => f.split(path.sep).join("/"))
    .filter((f) => !allowed(f))
    .filter((f) => /demoServer|demo\/guard|testSupport|fakeSupabase/.test(readFileSync(f, "utf8").replace(/\/\/.*$/gm, "")));
  assert.deepEqual(offenders, []);
  // what Render runs
  const render = readFileSync(path.join(serverDir, "package.json"), "utf8");
  assert.match(render, /"start": "node src\/server\.js"/);
});

test("Docker files: the API image defaults to the real server and real mode switches the demo off", () => {
  const dockerfile = readFileSync(path.join(serverDir, "Dockerfile"), "utf8");
  assert.match(dockerfile, /CMD \["node", "src\/server\.js"\]/);
  assert.doesNotMatch(dockerfile.replace(/^#.*$/gm, ""), /DEMO_FAKE_DATABASE/, "the image itself must not switch demo mode on");
  assert.match(dockerfile, /^USER node$/m);
  const ignore = readFileSync(path.join(serverDir, ".dockerignore"), "utf8").split("\n");
  assert.ok(ignore.includes(".env") && ignore.includes(".env.*"), "server/.dockerignore must exclude .env files");
  const webIgnore = readFileSync(path.join(repoDir, "client", ".dockerignore"), "utf8").split("\n");
  assert.ok(webIgnore.includes(".env") && webIgnore.includes(".env.*"), "client/.dockerignore must exclude .env files");
  const live = readFileSync(path.join(repoDir, "docker-compose.live.yml"), "utf8");
  assert.match(live, /src\/server\.js/);
  assert.match(live, /DEMO_FAKE_DATABASE: "false"/);
  const base = readFileSync(path.join(repoDir, "docker-compose.yml"), "utf8");
  assert.match(base, /src\/demoServer\.js/);
});

test("the health endpoint answers before the app, only for GET and HEAD", () => {
  const calls = [];
  const app = (req, res) => { calls.push(req.url); res.end("app"); };
  const handler = withHealth(app, "demo");
  const make = () => ({ status: null, body: null, writeHead(s) { this.status = s; }, end(b) { this.body = b; } });
  const get = make();
  handler({ method: "GET", url: `${HEALTH_PATH}?x=1` }, get);
  assert.equal(get.status, 200);
  assert.deepEqual(JSON.parse(get.body), { status: "ok", mode: "demo" });
  const head = make();
  handler({ method: "HEAD", url: HEALTH_PATH }, head);
  assert.equal(head.status, 200);
  assert.equal(head.body, undefined);
  const post = make();
  handler({ method: "POST", url: HEALTH_PATH }, post);
  handler({ method: "GET", url: "/api/employees" }, make());
  assert.deepEqual(calls, [HEALTH_PATH, "/api/employees"]);
});

const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer();
  s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); });
  s.on("error", reject);
});

test("the demo server boots with demo data and the documented logins work", { timeout: 60000 }, async () => {
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(here, "demoServer.js")], { cwd: serverDir, env: cleanEnv({ [DEMO_FLAG]: "true", PORT: String(port) }), stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  child.stdout.on("data", (d) => (output += d));
  child.stderr.on("data", (d) => (output += d));
  const base = `http://127.0.0.1:${port}`;
  try {
    let health;
    for (let i = 0; i < 100 && !health; i++) {
      health = await fetch(`${base}/api/health`).then((r) => r.json()).catch(() => null);
      if (!health) await new Promise((r) => setTimeout(r, 300));
    }
    assert.deepEqual(health, { status: "ok", mode: "demo" }, output);

    const login = (email, password) => fetch(`${base}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
    const cookieOf = (res) => res.headers.get("set-cookie").split(";")[0];

    const admin = await login("admin@payrollpro.example", "Demo-Pass-123");
    assert.equal(admin.status, 200, output);
    const me = await fetch(`${base}/api/auth/me`, { headers: { Cookie: cookieOf(admin) } }).then((r) => r.json());
    assert.equal(me.user.companies.length, 3, "three demo companies, in three currencies");
    assert.deepEqual(me.user.companies.map((c) => c.currency).sort(), ["JPY", "NGN", "USD"]);
    const companyId = me.user.companies[0].id;
    const withCompany = (cookie) => ({ Cookie: cookie, "X-Company-Id": companyId });
    assert.equal((await fetch(`${base}/api/employees`, { headers: { Cookie: cookieOf(admin) } })).status, 400, "several companies: the active one must be named");
    const employees = await fetch(`${base}/api/employees?limit=5`, { headers: withCompany(cookieOf(admin)) }).then((r) => r.json());
    assert.ok((Array.isArray(employees) ? employees : employees.items).length > 0, "demo employees exist");
    const runs = await fetch(`${base}/api/payroll/runs`, { headers: withCompany(cookieOf(admin)) }).then((r) => r.json());
    assert.ok(runs.length >= 1 && runs.every((r) => r.status === "locked"), "locked payroll runs exist");

    assert.equal((await login("hr@payrollpro.example", "Demo-Pass-123")).status, 200);
    assert.equal((await login("admin@payrollpro.example", "wrong-password")).status, 400, "a wrong password is refused");

    const viewer = await fetch(`${base}/api/auth/demo`, { method: "POST" });
    assert.equal(viewer.status, 200);
    const blockedWrite = await fetch(`${base}/api/positions`, { method: "POST", headers: { "Content-Type": "application/json", ...withCompany(cookieOf(viewer)) }, body: JSON.stringify({ title: "X", department: "Y" }) });
    assert.equal(blockedWrite.status, 403);

    const employee = await fetch(`${base}/api/auth/demo-employee`, { method: "POST" });
    assert.equal(employee.status, 200);
    const payslips = await fetch(`${base}/api/me/payslips`, { headers: { Cookie: cookieOf(employee) } }).then((r) => r.json());
    assert.ok(payslips.payslips.length > 0);
  } finally {
    child.kill();
  }
});
