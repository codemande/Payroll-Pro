// Express app without side effects (no database check, no listen) so tests can import it.
import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import employeeRoutes from "./routes/employeeRoutes.js";
import authRoutes from "./routes/authRoutes.js";
import positionRoutes from "./routes/positionRoutes.js";
import payrollRoutes from "./routes/payrollRoutes.js";
import leaveRoutes from "./routes/leaveRoutes.js";
import attendanceRoutes from "./routes/attendanceRoutes.js";
import meRoutes from "./routes/meRoutes.js";
import taxRuleRoutes from "./routes/taxRuleRoutes.js";
import auditRoutes from "./routes/auditRoutes.js";
import userRoutes from "./routes/userRoutes.js";
import notificationRoutes from "./routes/notificationRoutes.js";
import emailRoutes from "./routes/emailRoutes.js";
import deductionTypeRoute from "./routes/deductionTypeRoutes.js";
import companyRoutes from "./routes/companyRoutes.js";
import companyScope from "./middleware/companyScope.js";
import { apiLimiter } from "./utils/rateLimit.js";
import { allowedOrigins, originGuard, noStore } from "./middleware/security.js";
import { docsEnabled, docsHelmet, docsRouter, isDocsPath, DOCS_PATH } from "./docs/swagger.js";

const app = express();

// Behind Render's proxy the real visitor address is in X-Forwarded-For; trust exactly one proxy hop so rate limits
// count visitors, not the proxy (and cannot be dodged by sending a fake header). TRUST_PROXY overrides (0 = none).
const trust = process.env.TRUST_PROXY;
app.set("trust proxy", trust !== undefined && trust !== "" ? (/^\d+$/.test(trust) ? Number(trust) : trust) : process.env.NODE_ENV === "production" ? 1 : false);

// Security headers. This server only answers JSON, so the Content-Security-Policy forbids loading anything;
// "cross-origin" resource policy lets the app on another domain (Vercel) read the answers and downloads.
const apiHelmet = helmet({
  contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"], baseUri: ["'none'"], formAction: ["'none'"] } },
  crossOriginResourcePolicy: { policy: "cross-origin" },
  referrerPolicy: { policy: "no-referrer" },
});
// The API docs page (Swagger UI) is the one exception: it must load its own scripts and styles. Only /api/docs gets the looser policy.
const docsOn = docsEnabled();
app.use((req, res, next) => (docsOn && isDocsPath(req.path) ? docsHelmet(req, res, next) : apiHelmet(req, res, next)));

app.use(cors({
  origin: (origin, cb) => cb(null, !origin || allowedOrigins().includes(origin.replace(/\/+$/, ""))),
  credentials: true,
  methods: ["GET", "POST", "PUT", "DELETE"],
  exposedHeaders: ["Retry-After", "Content-Disposition"],
}));

app.use("/api", noStore, originGuard, apiLimiter);

// Middleware to parse incoming JSON requests (bodies here are small; bigger ones are refused with 413)
// (the employee import reads its own, bigger body inside its route, after sign-in and permission checks)
const smallJson = express.json({ limit: "200kb" });
app.use((req, res, next) => (req.path.startsWith("/api/employees/import") ? next() : smallJson(req, res, next)));

app.use(cookieParser());

// Log auth requests (method, path, status) to help debug login problems
if (process.env.NODE_ENV !== "test") {
  app.use("/api/auth", (req, res, next) => {
    res.on("finish", () => console.log(`[auth] ${req.method} ${req.originalUrl} -> ${res.statusCode}`));
    next();
  });
}

// Register API routes
if (docsOn) app.use(DOCS_PATH, docsRouter()); // interactive docs, see docs/swagger.js (API_DOCS=off disables)
app.use("/api/auth", authRoutes);
app.use("/api/employees", companyScope, employeeRoutes);
app.use("/api/positions", companyScope, positionRoutes);
app.use("/api/payroll", companyScope, payrollRoutes);
app.use("/api/deduction-types", companyScope, deductionTypeRoute);
app.use("/api/tax-rules", companyScope, taxRuleRoutes);
app.use("/api/leave", companyScope, leaveRoutes);
app.use("/api/attendance", companyScope, attendanceRoutes);
app.use("/api/me", companyScope, meRoutes); // employee self-service portal
app.use("/api/audit-log", companyScope, auditRoutes); // read-only: the log is append-only
app.use("/api/users", companyScope, userRoutes); // staff logins and roles (administrators only)
app.use("/api/notifications", companyScope, notificationRoutes); // every login's own bell and email settings
app.use("/api/email", companyScope, emailRoutes); // email send log, test email
app.use("/api/companies", companyRoutes); // the logins' companies, company settings, exchange rates, all-companies overview // email send log, test email

// Always answer errors as JSON (bad JSON bodies, etc.) instead of Express's HTML page
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err?.type === "entity.parse.failed") return res.status(400).json({ message: "Request body is not valid JSON" });
  if (err?.type === "entity.too.large") return res.status(413).json({ message: "Request body is too large" });
  console.error("Unhandled error:", err);
  res.status(500).json({ message: "Server error" });
});

export default app;
