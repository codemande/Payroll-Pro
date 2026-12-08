// Browser-facing protections that are not rate limits.
//
// originGuard: the login cookie is SameSite=None in production (the app and the API live on different sites), so a
// browser would attach it to a form posted from ANY website. Real browsers always send an Origin header on such
// requests, so a state-changing request whose Origin is not one of ours is refused (CSRF defence in depth; CORS
// already stops other sites from reading answers). Requests without an Origin (curl, server-to-server, tests) pass:
// they cannot ride on a victim's cookie.
export const allowedOrigins = () =>
  (process.env.CLIENT_URL || "http://localhost:5173")
    .split(",")
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter(Boolean);

export const originGuard = (req, res, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (!origin || allowedOrigins().includes(origin.replace(/\/+$/, ""))) return next();
  res.status(403).json({ message: "This request came from an untrusted website and was blocked.", code: "BAD_ORIGIN" });
};

// Everything under /api is personal or payroll data: never let a browser or proxy keep a copy.
export const noStore = (req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
};
