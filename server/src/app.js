// Express app without side effects (no database check, no listen) so tests can import it.
import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import employeeRoutes from "./routes/employeeRoutes.js";
import authRoutes from "./routes/authRoutes.js";
import positionRoutes from "./routes/positionRoutes.js";
import payrollRoutes from "./routes/payrollRoutes.js";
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

export default app;
