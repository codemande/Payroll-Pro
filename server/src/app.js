// Express app without side effects (no database check, no listen) so tests can import it.
import express from "express";
import cors from "cors";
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
import deductionTypeRoute from "./routes/deductionTypeRoutes.js";

const app = express();

app.use(cors({
  origin: process.env.CLIENT_URL || "http://localhost:5173",
  credentials: true,
  methods: ["GET", "POST", "PUT", "DELETE"],
}));

// Middleware to parse incoming JSON requests
app.use(express.json());

app.use(cookieParser());

// Log auth requests (method, path, status) to help debug login problems
if (process.env.NODE_ENV !== "test") {
  app.use("/api/auth", (req, res, next) => {
    res.on("finish", () => console.log(`[auth] ${req.method} ${req.originalUrl} -> ${res.statusCode}`));
    next();
  });
}

// Register API routes
app.use("/api/auth", authRoutes);
app.use("/api/employees", employeeRoutes);
app.use("/api/positions", positionRoutes);
app.use("/api/payroll", payrollRoutes);
app.use("/api/deduction-types", deductionTypeRoute);
app.use("/api/tax-rules", taxRuleRoutes);
app.use("/api/leave", leaveRoutes);
app.use("/api/attendance", attendanceRoutes);
app.use("/api/me", meRoutes); // employee self-service portal
app.use("/api/audit-log", auditRoutes); // read-only: the log is append-only
app.use("/api/users", userRoutes); // staff logins and roles (administrators only)

// Always answer errors as JSON (bad JSON bodies, etc.) instead of Express's HTML page
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err?.type === "entity.parse.failed") return res.status(400).json({ message: "Request body is not valid JSON" });
  if (err?.type === "entity.too.large") return res.status(413).json({ message: "Request body is too large" });
  console.error("Unhandled error:", err);
  res.status(500).json({ message: "Server error" });
});

export default app;
