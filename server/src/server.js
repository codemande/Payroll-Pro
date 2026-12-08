import 'dotenv/config'
import http from "node:http";
import connectDB from "./config/db.js";
import app from "./app.js";
import { withHealth } from "./health.js";

const PORT = process.env.PORT || 8000

// Verify the Supabase connection
connectDB();

// Start the server (GET /api/health answers before the app, see health.js)
http.createServer(withHealth(app)).listen(PORT, () => console.log(`Server running on port ${PORT}`));
