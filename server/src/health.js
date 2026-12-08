// A tiny health endpoint for Docker, Render and uptime checks: GET /api/health answers {"status":"ok","mode":"live"}.
// It sits in front of the Express app (not inside it), so it needs no sign-in, is not rate limited and does not touch
// the database: it only says the process is up and answering. `mode` is "demo" when the fake-database demo server runs.
export const HEALTH_PATH = "/api/health";

export const withHealth = (app, mode = "live") => (req, res) => {
  const path = (req.url || "").split("?")[0];
  if (path === HEALTH_PATH && (req.method === "GET" || req.method === "HEAD")) {
    res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    return res.end(req.method === "HEAD" ? undefined : JSON.stringify({ status: "ok", mode }));
  }
  return app(req, res);
};
