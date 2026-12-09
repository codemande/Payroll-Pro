// A few example notifications for the demo logins, so the bell is not empty when a visitor tries the demo.
// Used by create-demo-user.js (viewer), create-demo-employee.js (employee) and the Docker demo server (admin and HR).
// Does nothing when the login already has notifications, or when migration 011 has not been run yet.
import { supabase, unwrap } from "../src/config/db.js";

const monthLabel = (monthsBack) => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - monthsBack, 1)).toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
};
const hoursAgo = (h) => new Date(Date.now() - h * 3600_000).toISOString();

const STAFF = () => [
  { kind: "leave_requested", title: "New leave request from Ada Obi", body: "Ada Obi asked for Annual Leave (3 days). It is waiting for a decision.", link: "/leave", read: false, at: hoursAgo(2) },
  { kind: "run_locked", title: `Payroll for ${monthLabel(1)} was locked`, body: "All payslips are now final. You can email them to employees from the run page.", link: "/payroll-runs", read: false, at: hoursAgo(26) },
  { kind: "leave_requested", title: "New leave request from Tunde Bello", body: "Tunde Bello asked for Sick Leave (2 days). It is waiting for a decision.", link: "/leave", read: true, at: hoursAgo(80) },
];
const EMPLOYEE = () => [
  { kind: "payslip_ready", title: `Your payslip for ${monthLabel(1)} is ready`, body: "Open it in the employee portal to read or download it.", link: "/portal/payslips", read: false, at: hoursAgo(26) },
  { kind: "leave_decided", title: "Your leave was approved", body: "Annual Leave (3 days) was approved.", link: "/portal/leave", read: true, at: hoursAgo(120) },
];

// kind: "staff" (admin, hr, viewer) or "employee". Returns how many were added.
export const ensureDemoNotifications = async (userId, kind = "staff") => {
  try {
    const have = unwrap(await supabase.from("notifications").select("id").eq("user_id", userId).limit(1));
    if (have.length) return 0;
    const rows = (kind === "employee" ? EMPLOYEE() : STAFF()).map((n) => ({
      user_id: userId, kind: n.kind, title: n.title, body: n.body, link: n.link, entity_type: null, entity_id: null, read_at: n.read ? n.at : null, created_at: n.at,
    }));
    unwrap(await supabase.from("notifications").insert(rows));
    return rows.length;
  } catch (error) {
    if (/notifications|PGRST205|42P01|schema cache/i.test(`${error?.code} ${error?.message}`)) return 0; // migration 011 not run yet
    throw error;
  }
};
