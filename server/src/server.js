import 'dotenv/config'
import connectDB from "./config/db.js";
import app from "./app.js";

const PORT = process.env.PORT || 8000

// Verify the Supabase connection
connectDB();

// Start the server
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
