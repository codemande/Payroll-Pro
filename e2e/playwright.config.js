import { defineConfig, devices } from "@playwright/test";

// End-to-end tests: a real browser drives the real React app, which talks to the real Express server.
// Only the database is replaced: the server runs on the in-memory fake Supabase (harness/api.mjs), so nothing
// here needs a Supabase project, keys or the internet.
const API_PORT = Number(process.env.E2E_API_PORT || 4010);
const CLIENT_PORT = Number(process.env.E2E_CLIENT_PORT || 4173);
const API = `http://127.0.0.1:${API_PORT}`;
const CLIENT = `http://127.0.0.1:${CLIENT_PORT}`;
const CI = !!process.env.CI;

export default defineConfig({
  testDir: "./tests",
  outputDir: "./test-results",
  // One browser at a time: every test starts from the same database, and there is only one database.
  workers: 1,
  fullyParallel: false,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  timeout: 30_000,
  expect: { timeout: 7_000 },
  reporter: CI ? [["list"], ["html", { open: "never" }]] : [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: CLIENT,
    viewport: { width: 1280, height: 800 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
    acceptDownloads: true,
    // Optional: use a Chrome/Chromium you already have instead of the one `playwright install` downloads
    launchOptions: {
      ...(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}),
      // Only for locked-down containers (running as root): PW_NO_SANDBOX=1
      ...(process.env.PW_NO_SANDBOX ? { args: ["--no-sandbox"] } : {}),
    },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } }],
  webServer: [
    {
      name: "API (fake database)",
      command: "node harness/api.mjs",
      url: `${API}/__e2e/health`,
      reuseExistingServer: !CI,
      timeout: 30_000,
      env: { E2E_API_PORT: String(API_PORT), E2E_CLIENT_URL: CLIENT },
      stdout: "ignore",
      stderr: "pipe",
    },
    {
      name: "React app (production build)",
      // Builds the client into e2e/.client-dist (your own client/dist is left alone) and serves that build.
      command:
        "npm --prefix ../client run build -- --outDir ../e2e/.client-dist --emptyOutDir && " +
        `npm --prefix ../client run preview -- --outDir ../e2e/.client-dist --host 127.0.0.1 --port ${CLIENT_PORT} --strictPort`,
      url: CLIENT,
      reuseExistingServer: !CI,
      timeout: 240_000,
      env: { VITE_API_URL: `${API}/api` },
    },
  ],
});
