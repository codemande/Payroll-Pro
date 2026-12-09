// API docs: the OpenAPI document must describe exactly the routes the Express app really has (same paths, methods,
// sign-in requirement and access level), be valid OpenAPI, and be served safely at /api/docs.
//
// The route list is read from the app itself: before the app is imported, Express's router is wrapped so every
// router.use(...) and router.route(...) call is recorded. Nothing is guessed from file names.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import express from "express";
import SwaggerParser from "@apidevtools/swagger-parser";

process.env.NODE_ENV = "test";
process.env.SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_test";
process.env.JWT_SECRET = "test-secret";
process.env.CLIENT_URL = "https://app.example.test";

// ---- record how the app is wired (must happen BEFORE app.js is imported)
const Router = express.Router.prototype;
const useCalls = [];
const routeCalls = [];
const flat = (a) => a.flat(Infinity);
const origUse = Router.use;
const origRoute = Router.route;
Router.use = function (...args) {
  const path = typeof args[0] === "string" ? args[0] : "/";
  useCalls.push({ router: this, path, fns: flat(typeof args[0] === "string" ? args.slice(1) : args) });
  return origUse.apply(this, args);
};
Router.route = function (path) {
  const route = origRoute.call(this, path);
  routeCalls.push({ router: this, path, route });
  return route;
};

const { default: app } = await import("./app.js");
const { default: spec, GUARDS, rolesFor } = await import("./docs/openapi.js");
const { default: authMiddleware } = await import("./middleware/authMiddleware.js");
const access = await import("./middleware/access.js");
const { can } = await import("./utils/permissions.js");

// ---- walk the recorded wiring into a flat list: { method, path, handlers: [fn...] }
const join = (a, b) => `${a}/${b}`.replace(/\/+/g, "/");
const collect = (router, prefix, inherited, out) => {
  // middleware added with router.use(fn) (no path) runs for every route of that router, e.g. router.use(auth) in meRoutes.js
  const everyRoute = useCalls.filter((c) => c.router === router && c.path === "/").flatMap((c) => c.fns.filter((f) => !Array.isArray(f?.stack)));
  for (const r of routeCalls.filter((c) => c.router === router)) {
    const handlers = [...inherited, ...everyRoute, ...r.route.stack.map((l) => l.handle)];
    for (const method of Object.keys(r.route.methods)) out.push({ method, path: join(prefix, r.path), handlers });
  }
  for (const u of useCalls.filter((c) => c.router === router)) {
    const children = u.fns.filter((f) => Array.isArray(f?.stack));
    const plain = u.fns.filter((f) => !Array.isArray(f?.stack));
    for (const child of children) collect(child, join(prefix, u.path), [...inherited, ...plain], out);
  }
  return out;
};
const actual = collect(app.router, "/", [], [])
  .map((r) => ({ ...r, path: r.path.replace(/\/$/, "") }))
  .filter((r) => !r.path.startsWith("/api/docs")); // the docs page is not part of the API it describes

const normalise = (p) => p.replace(/:[A-Za-z]+/g, "{}").replace(/\{[A-Za-z]+\}/g, "{}");
const key = (method, path) => `${method.toUpperCase()} ${normalise(path)}`;
const specOps = [];
for (const [path, item] of Object.entries(spec.paths)) {
  for (const [method, operation] of Object.entries(item)) specOps.push({ method, path: `/api${path}`, operation });
}

const GUARD_FNS = Object.fromEntries(Object.keys(GUARDS).map((name) => [name, access[name]]));
const guardOf = (handlers) => {
  for (const h of [...handlers].reverse()) {
    const name = Object.keys(GUARD_FNS).find((n) => GUARD_FNS[n] === h);
    if (name) return name;
  }
  return null;
};

test("the route recorder found the routes (sanity)", () => {
  assert.ok(actual.length > 80, `expected more than 80 routes, found ${actual.length}`);
  assert.ok(actual.some((r) => key(r.method, r.path) === "GET /api/employees/{}/history"), "nested routers are followed");
});

test("every route registered in the Express app is described in the OpenAPI document", () => {
  const documented = new Set(specOps.map((o) => key(o.method, o.path)));
  const missing = actual.map((r) => key(r.method, r.path)).filter((k) => !documented.has(k));
  assert.deepEqual(missing, [], `Add these routes to server/src/docs/openapi.js:\n  ${missing.join("\n  ")}`);
});

test("the OpenAPI document does not describe routes that do not exist", () => {
  const real = new Set(actual.map((r) => key(r.method, r.path)));
  const extra = specOps.map((o) => key(o.method, o.path)).filter((k) => !real.has(k));
  assert.deepEqual(extra, [], `These documented routes are not in the app (remove or fix them):\n  ${extra.join("\n  ")}`);
});

test("each route is documented once, with unique operation ids", () => {
  const ids = specOps.map((o) => o.operation.operationId);
  assert.equal(new Set(ids).size, ids.length, "operationId must be unique");
  assert.ok(ids.every(Boolean), "every operation needs an operationId");
});

test("the document is valid OpenAPI 3 and every $ref resolves", async () => {
  const api = await SwaggerParser.validate(structuredClone(spec));
  assert.match(api.openapi, /^3\./);
});

test("sign-in requirement and access level in the document match the real middleware", () => {
  const problems = [];
  for (const r of actual) {
    const o = specOps.find((s) => key(s.method, s.path) === key(r.method, r.path))?.operation;
    if (!o) continue; // reported by the coverage test
    const name = `${r.method.toUpperCase()} ${r.path}`;
    const usesAuth = r.handlers.includes(authMiddleware);
    const guard = guardOf(r.handlers);
    const requiresCookie = (o.security ?? []).length > 0 && o.security.every((s) => s.cookieAuth);
    const optionalCookie = (o.security ?? []).some((s) => Object.keys(s).length === 0) && (o.security ?? []).some((s) => s.cookieAuth);
    const publicRoute = Array.isArray(o.security) && o.security.length === 0;

    if (guard) {
      if (o["x-guard"] !== guard) problems.push(`${name}: uses ${guard} but the document says ${o["x-guard"]}`);
      if (!usesAuth) problems.push(`${name}: has ${guard} but no sign-in middleware before it`);
      const roles = ["admin", "hr", "viewer"].filter((role) => can(role, GUARDS[guard].permission));
      assert.deepEqual(rolesFor(guard), roles);
      assert.deepEqual(o["x-roles"], roles, `${name}: x-roles`);
      if (!requiresCookie) problems.push(`${name}: needs a sign-in cookie in \`security\``);
      if (!o.responses?.[401] || !o.responses?.[403]) problems.push(`${name}: should document 401 and 403`);
    } else if (usesAuth) {
      if (!requiresCookie) problems.push(`${name}: needs sign-in but the document does not say so`);
    } else if (!publicRoute && !optionalCookie) {
      // routes with their own check (portal guard, bootstrap register, ...) must at least say how they are secured
      if (!(o["x-guard"] && ["portal", "portalWrite", "staffSecurity", "signedIn", "bootstrapOrAdmin"].includes(o["x-guard"]))) problems.push(`${name}: unclear security in the document`);
    }
    if (!usesAuth && requiresCookie && !optionalCookie) problems.push(`${name}: the document says sign-in is needed but the route has no sign-in middleware`);
  }
  assert.deepEqual(problems, []);
});

test("every operation has a summary, a tag, an error shape and a rate-limit answer where limited", () => {
  const problems = [];
  const tagNames = new Set(spec.tags.map((t) => t.name));
  for (const { method, path, operation: o } of specOps) {
    const name = `${method.toUpperCase()} ${path}`;
    if (!o.summary) problems.push(`${name}: no summary`);
    if (!o.tags?.length || !o.tags.every((t) => tagNames.has(t))) problems.push(`${name}: tag missing or not declared in spec.tags`);
    if (!Object.keys(o.responses).some((c) => /^2/.test(c))) problems.push(`${name}: no success response`);
    if (!o.responses[500]) problems.push(`${name}: no 500`);
    if (o.requestBody && !o.responses[400]) problems.push(`${name}: has a body but no 400`);
    if (!o["x-roles"]?.length) problems.push(`${name}: no x-roles`);
  }
  assert.deepEqual(problems, []);
});

test("rate-limited routes in the document match the real limiters", () => {
  // Routes that use one of the named limiters in rateLimit.js must document a 429.
  const limiterNames = ["loginLimiter", "loginAccountLimiter", "demoLimiter", "registerLimiter", "passwordLimiter", "mfaVerifyLimiter", "mfaManageLimiter", "adminSensitiveLimiter", "employeeImportLimiter", "emailSendLimiter"];
  return import("./utils/rateLimit.js").then((rl) => {
    const fns = new Set(limiterNames.map((n) => rl[n]).filter(Boolean));
    assert.ok(fns.size >= 9, "limiters found");
    const problems = [];
    for (const r of actual) {
      if (!r.handlers.some((h) => fns.has(h))) continue;
      const o = specOps.find((s) => key(s.method, s.path) === key(r.method, r.path))?.operation;
      if (o && !o.responses[429]) problems.push(`${r.method.toUpperCase()} ${r.path}: uses a rate limiter but the document has no 429`);
    }
    assert.deepEqual(problems, []);
  });
});

test("list endpoints document the real sort and filter names", () => {
  const employees = spec.paths["/employees"].get.parameters;
  const sort = employees.find((p) => p.name === "sort");
  assert.ok(sort.schema.enum.includes("salary") && sort.schema.enum.includes("hireDate"));
  const status = employees.find((p) => p.name === "status");
  assert.deepEqual(status.schema.enum, ["active", "inactive"]);
});

// ---- the docs page itself
let server;
let base;
before(async () => {
  await new Promise((r) => (server = app.listen(0, r)));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

test("GET /api/docs/openapi.json serves the document without signing in", async () => {
  const res = await fetch(`${base}/api/docs/openapi.json`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.openapi, spec.openapi);
  assert.equal(Object.keys(body.paths).length, Object.keys(spec.paths).length);
});

test("GET /api/docs serves the Swagger UI page with a CSP that allows only this server", async () => {
  const redirect = await fetch(`${base}/api/docs`, { redirect: "manual" });
  assert.equal(redirect.status, 302);
  assert.equal(redirect.headers.get("location"), "/api/docs/");

  const res = await fetch(`${base}/api/docs/`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /text\/html/);
  const html = await res.text();
  assert.match(html, /swagger-ui/i);
  const csp = res.headers.get("content-security-policy");
  assert.match(csp, /script-src 'self'/);
  assert.doesNotMatch(csp, /script-src[^;]*unsafe-inline/, "no inline scripts");
  assert.doesNotMatch(csp, /unsafe-eval/);
  assert.doesNotMatch(csp, /https?:\/\//, "nothing is loaded from another site");
  assert.match(csp, /frame-ancestors 'none'/);
  assert.equal(res.headers.get("cache-control"), "no-store");

  for (const file of ["swagger-ui-bundle.js", "swagger-ui.css", "swagger-ui-init.js"]) {
    const asset = await fetch(`${base}/api/docs/${file}`);
    assert.equal(asset.status, 200, file);
  }
});

test("the strict JSON-only CSP stays in place for the rest of the API", async () => {
  const res = await fetch(`${base}/api/auth/me`);
  assert.equal(res.status, 401);
  const csp = res.headers.get("content-security-policy");
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /frame-ancestors 'none'/);
  const docs = (await fetch(`${base}/api/docs/`)).headers.get("content-security-policy");
  assert.notEqual(csp, docs, "only /api/docs gets the Swagger UI policy");
  assert.doesNotMatch(docs, /default-src 'none'/);
});

test("the docs page is not a way around sign-in: data routes still answer 401", async () => {
  for (const path of ["/api/employees", "/api/users", "/api/audit-log", "/api/payroll/runs", "/api/me"]) {
    const res = await fetch(`${base}${path}`);
    assert.equal(res.status, 401, path);
  }
});

test("Swagger UI is limited to GET requests and does not keep credentials", async () => {
  const init = await (await fetch(`${base}/api/docs/swagger-ui-init.js`)).text();
  assert.match(init, /supportedSubmitMethods/);
  assert.match(init, /"get"/);
  assert.match(init, /"persistAuthorization": ?false/);
});

test("API_DOCS=off removes the docs completely (the rest of the API is unaffected)", () => {
  // A fresh process, because the app decides at start-up whether to mount the docs.
  const code = `
    const { default: app } = await import("./src/app.js");
    const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
    const base = "http://127.0.0.1:" + server.address().port;
    const docs = await fetch(base + "/api/docs/");
    const spec = await fetch(base + "/api/docs/openapi.json");
    const me = await fetch(base + "/api/auth/me");
    console.log(JSON.stringify([docs.status, spec.status, me.status, me.headers.get("content-security-policy").includes("default-src 'none'")]));
    server.close();
  `;
  const out = spawnSync(process.execPath, ["--input-type=module", "-e", code], {
    cwd: new URL("..", import.meta.url),
    env: { ...process.env, API_DOCS: "off" },
    encoding: "utf8",
  });
  assert.equal(out.status, 0, out.stderr);
  assert.deepEqual(JSON.parse(out.stdout.trim().split("\n").pop()), [404, 404, 401, true]);
});
