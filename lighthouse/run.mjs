// Lighthouse scores for Payroll Pro, measured the same way every time.
//
//   cd lighthouse && npm install && npm run lighthouse
//
// What it does: builds the client (production build) into lighthouse/.dist, starts the real Express API on the in-memory fake
// database (the same harness the end-to-end tests use), serves the build with gzip and long-lived caching (like nginx or Vercel
// do), signs in, and runs Lighthouse on each page in light and dark mode. It prints a table of the median of several runs.
//
// Settings (environment variables, all optional):
//   LH_RUNS=3          runs per page and theme; the median is reported
//   LH_THEMES=light,dark
//   LH_PAGES=login,dashboard   only these pages (ids are in the list below)
//   LH_SKIP_BUILD=1    reuse the build in lighthouse/.dist
//   LH_LABEL=after     name of the results file
//   CHROME_PATH=...    Chrome/Chromium to use (default: the Chrome installed on this computer)
//   LH_NO_SANDBOX=1    needed when running as root (containers)
//
// Numbers are from a local production build on fake data with Lighthouse's default simulated "mobile, slow 4G" throttling.
// They are for comparing one build with another on the same machine. They are not what visitors of the live site get.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import lighthouse from "lighthouse";
import * as chromeLauncher from "chrome-launcher";
import { chromium } from "playwright-core";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const API_PORT = Number(process.env.LH_API_PORT || 4110);
const CLIENT_PORT = Number(process.env.LH_CLIENT_PORT || 4111);
const API = `http://127.0.0.1:${API_PORT}`;
const CLIENT = `http://127.0.0.1:${CLIENT_PORT}`;
const DIST = path.join(here, ".dist");
const PASSWORD = "Correct-horse-1"; // the password of every account in e2e/harness/seed.mjs
const RUNS = Number(process.env.LH_RUNS || 3);
const THEMES = (process.env.LH_THEMES || "light,dark").split(",");
const ONLY = process.env.LH_PAGES ? process.env.LH_PAGES.split(",") : null;
const LABEL = process.env.LH_LABEL || "latest";
const CATEGORIES = ["performance", "accessibility", "best-practices", "seo"];

// 1. Build the client for this API address
if (!process.env.LH_SKIP_BUILD) {
  console.log("Building the client...");
  const build = spawnSync("npm", ["--prefix", path.join(root, "client"), "run", "build", "--", "--outDir", DIST, "--emptyOutDir"], {
    stdio: "inherit",
    env: { ...process.env, VITE_API_URL: `${API}/api` },
  });
  if (build.status !== 0) process.exit(build.status || 1);
}
if (!fs.existsSync(path.join(DIST, "index.html"))) throw new Error("No build found in lighthouse/.dist. Run without LH_SKIP_BUILD.");

// 2. The API on the fake database
const apiProcess = spawn(process.execPath, [path.join(root, "e2e", "harness", "api.mjs")], {
  env: { ...process.env, E2E_API_PORT: String(API_PORT), E2E_CLIENT_URL: CLIENT },
  stdio: ["ignore", "ignore", "inherit"],
});

// 3. A static server for the build: gzip, immutable caching for hashed files, index.html for every unknown path
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json", ".woff2": "font/woff2", ".png": "image/png", ".txt": "text/plain" };
const staticServer = http.createServer((req, res) => {
  const urlPath = decodeURIComponent(req.url.split("?")[0]);
  let file = path.join(DIST, urlPath);
  if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, "index.html");
  const ext = path.extname(file);
  const body = fs.readFileSync(file);
  const headers = { "Content-Type": types[ext] || "application/octet-stream", "X-Content-Type-Options": "nosniff" };
  headers["Cache-Control"] = file.includes(`${path.sep}assets${path.sep}`) ? "public, max-age=31536000, immutable" : "no-cache";
  const gzip = /gzip/.test(req.headers["accept-encoding"] || "") && [".html", ".js", ".css", ".svg", ".json", ".txt"].includes(ext) && body.length > 1024;
  if (gzip) {
    headers["Content-Encoding"] = "gzip";
    headers.Vary = "Accept-Encoding";
    res.writeHead(200, headers);
    res.end(zlib.gzipSync(body, { level: 5 }));
  } else {
    res.writeHead(200, headers);
    res.end(body);
  }
});
await new Promise((resolve) => staticServer.listen(CLIENT_PORT, "127.0.0.1", resolve));

const cleanup = async () => {
  staticServer.close();
  apiProcess.kill();
};
process.on("SIGINT", async () => {
  await cleanup();
  process.exit(130);
});

try {
  // Wait for the API
  for (let i = 0; ; i++) {
    try {
      if ((await fetch(`${API}/__e2e/health`)).ok) break;
    } catch {
      /* not up yet */
    }
    if (i > 100) throw new Error("The API did not start. Run `cd e2e && npm install` and `cd ../server && npm install` first.");
    await new Promise((r) => setTimeout(r, 200));
  }

  // 4. Find something to open for the detail pages
  const cookieOf = async (email) => {
    const r = await fetch(`${API}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: PASSWORD }) });
    return r.headers.get("set-cookie").split(";")[0];
  };
  const admin = await cookieOf("admin@e2e.test");
  const employees = await (await fetch(`${API}/api/employees`, { headers: { Cookie: admin } })).json();
  const employeeList = Array.isArray(employees) ? employees : employees.data || employees.items || employees.employees;
  const employeeId = employeeList[0].id ?? employeeList[0]._id;
  const lock = await (await fetch(`${API}/__e2e/lock-run`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ period: new Date().toISOString().slice(0, 7) }) })).json();

  const PAGES = [
    { id: "login", who: null, path: "/login" },
    { id: "dashboard", who: "admin", path: "/" },
    { id: "employees", who: "admin", path: "/employees" },
    { id: "employee-detail", who: "admin", path: `/employees/${employeeId}` },
    { id: "payroll-runs", who: "admin", path: "/payroll-runs" },
    { id: "payroll-run-detail", who: "admin", path: `/payroll-runs/${lock.id}` },
    { id: "leave", who: "admin", path: "/leave" },
    { id: "tax-rules", who: "admin", path: "/tax-rules" },
    { id: "audit-log", who: "admin", path: "/audit-log" },
    { id: "portal-payslips", who: "employee", path: "/portal/payslips" },
  ].filter((p) => !ONLY || ONLY.includes(p.id));
  const EMAIL = { admin: "admin@e2e.test", employee: "ada.okafor@e2e.test" };

  // 5. Measure
  const chromeFlags = ["--headless=new", "--disable-gpu", "--disable-dev-shm-usage"];
  if (process.env.LH_NO_SANDBOX || process.getuid?.() === 0) chromeFlags.push("--no-sandbox");
  const rows = [];
  let chromeVersion = "";
  for (const who of [null, "admin", "employee"]) {
    const group = PAGES.filter((p) => p.who === who);
    if (!group.length) continue;
    for (const theme of THEMES) {
      const chrome = await chromeLauncher.launch({ chromeFlags, ...(process.env.CHROME_PATH ? { chromePath: process.env.CHROME_PATH } : {}) });
      const browser = await chromium.connectOverCDP(`http://127.0.0.1:${chrome.port}`);
      chromeVersion = browser.version();
      const context = browser.contexts()[0];
      const page = context.pages()[0] || (await context.newPage());
      await page.goto(`${CLIENT}/login`);
      await page.evaluate((t) => localStorage.setItem("payrollpro-theme", t), theme);
      if (who) {
        await page.reload();
        await page.getByLabel("Email").fill(EMAIL[who]);
        await page.getByLabel("Password").fill(PASSWORD);
        await page.getByRole("button", { name: "Sign In" }).click();
        await page.waitForURL((u) => !u.pathname.endsWith("/login"));
        await page.waitForLoadState("networkidle");
      }
      for (const pg of group) {
        for (let run = 0; run < RUNS; run++) {
          // Keep the sign-in cookie, but start every run with an empty HTTP cache: a first visit
          const cdp = await context.newCDPSession(page);
          await cdp.send("Network.clearBrowserCache");
          await cdp.detach();
          const { lhr } = await lighthouse(CLIENT + pg.path, { port: chrome.port, output: "json", logLevel: "error", disableStorageReset: true, onlyCategories: CATEGORIES });
          if (lhr.runtimeError) throw new Error(`${pg.id} (${theme}): ${lhr.runtimeError.message}`);
          const a = lhr.audits;
          const row = {
            page: pg.id, theme, run,
            scores: Object.fromEntries(CATEGORIES.map((c) => [c, Math.round(lhr.categories[c].score * 100)])),
            lcp: a["largest-contentful-paint"].numericValue, tbt: a["total-blocking-time"].numericValue, cls: a["cumulative-layout-shift"].numericValue,
            bytes: a["total-byte-weight"].numericValue, lighthouse: lhr.lighthouseVersion,
          };
          rows.push(row);
          console.log(`${pg.id.padEnd(20)} ${theme.padEnd(5)} run ${run + 1}/${RUNS}  P${row.scores.performance} A${row.scores.accessibility} BP${row.scores["best-practices"]} SEO${row.scores.seo}`);
        }
      }
      await browser.close().catch(() => {});
      await chrome.kill();
    }
  }

  // 6. Report: median of the runs, per page and theme
  const median = (xs) => [...xs].sort((x, y) => x - y)[Math.floor(xs.length / 2)];
  const groups = new Map();
  for (const r of rows) {
    const key = `${r.page}|${r.theme}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const table = [...groups.entries()].map(([key, g]) => {
    const [pageId, theme] = key.split("|");
    return { page: pageId, theme, ...Object.fromEntries(CATEGORIES.map((c) => [c, median(g.map((r) => r.scores[c]))])), lcp: median(g.map((r) => r.lcp)), tbt: median(g.map((r) => r.tbt)), cls: median(g.map((r) => r.cls)), kb: median(g.map((r) => r.bytes)) / 1024 };
  });
  const avg = (c) => Math.round(table.reduce((s, t) => s + t[c], 0) / table.length);
  const md = [
    `Lighthouse ${rows[0]?.lighthouse}, ${chromeVersion}, ${RUNS} run(s) per row (median), ${new Date().toISOString().slice(0, 10)}`,
    "",
    "| Page | Theme | Performance | Accessibility | Best practices | SEO | LCP (s) | TBT (ms) | Transfer (KB) |",
    "|---|---|---:|---:|---:|---:|---:|---:|---:|",
    ...table.map((t) => `| ${t.page} | ${t.theme} | ${t.performance} | ${t.accessibility} | ${t["best-practices"]} | ${t.seo} | ${(t.lcp / 1000).toFixed(1)} | ${Math.round(t.tbt)} | ${Math.round(t.kb)} |`),
    `| **average** | | **${avg("performance")}** | **${avg("accessibility")}** | **${avg("best-practices")}** | **${avg("seo")}** | | | |`,
    "",
  ].join("\n");
  fs.mkdirSync(path.join(here, "results"), { recursive: true });
  fs.writeFileSync(path.join(here, "results", `${LABEL}.json`), JSON.stringify(rows, null, 1));
  fs.writeFileSync(path.join(here, "results", `${LABEL}.md`), md);
  console.log("\n" + md);
  console.log(`Saved lighthouse/results/${LABEL}.md and .json`);
} finally {
  await cleanup();
}
