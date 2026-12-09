// Seed script: fills the database with realistic fake data so every screen has something to show.
//
//   npm run seed                 add / refresh the demo data (safe to run again)
//   npm run seed -- --reset      delete the demo data, then create it again
//   npm run seed -- --clean      delete the demo data only
//
// Flags: --yes (skip the confirmation question), --allow-production (needed when NODE_ENV=production),
//        --demo-email-log (Docker demo only: add a fake "payslips emailed" history, see seedEmailLog)
//
// What counts as "demo data": employees numbered EMP-1001 to EMP-10xx whose email ends in @example.com
// (their deductions, salary history, leave requests and attendance marks go with them), the older SEED-xxxx employees from the first version
// of this script, plus the demo positions and deduction types listed below, but only when nothing else uses them.
// Your admin account is never read or changed. Demo employee portal logins (see create-demo-employee) are removed
// together with the demo employee they belong to.
//
// It also locks payroll runs for the last three full months (only months that have no run yet), so the employee
// portal and the Payroll Runs page have payslips to show. A locked run can never be changed or deleted, so
// --reset leaves those runs alone. Demo employees get the same id every time (made from their number), so after
// a --reset the payslips in those runs still belong to them.
// It also adds some demo history to the audit log (needs migration 008). The log is append-only, so --reset and --clean
// cannot remove those entries, and they are only added once.
import "dotenv/config";
import crypto from "node:crypto";
import readline from "node:readline/promises";
import { supabase, unwrap } from "../src/config/db.js";
import PayrollRun from "../src/models/PayrollRun.model.js";
import TaxRuleSet from "../src/models/TaxRuleSet.model.js";
import AuditLog from "../src/models/AuditLog.model.js";
import Employee from "../src/models/Employee.model.js";
import { payslipEmail } from "../src/mail/templates.js";
import { validateRuleSet } from "../src/utils/taxRules.js";
import { takeSnapshot } from "../src/controllers/payrollRunController.js";
import { MONTHS_PER_YEAR } from "../src/config/payroll.js";
import { validate } from "../src/utils/validators.js";
import {
  employeeSchema,
  positionSchema,
  deductionTypeSchema,
  employeeDeductionSchema,
  salaryHistorySchema,
  leaveTypeSchema,
} from "../src/utils/schemas.js";
import { pickCurrentSalary } from "../src/utils/salaryHistoryMath.js";
import { workingDaysBetween, isWorkingDay, eachDay, rangesOverlap } from "../src/utils/attendance.js";

const args = new Set(process.argv.slice(2));
const KNOWN = new Set(["--reset", "--clean", "--yes", "--allow-production", "--demo-email-log"]);
for (const a of args) {
  if (!KNOWN.has(a)) {
    console.error(`Unknown option ${a}. Options: ${[...KNOWN].join(" ")}`);
    process.exit(1);
  }
}

// ---------- fixed demo content ----------
const LEGACY_PREFIX = "SEED-"; // employee numbers made by the first version of this script
const DEMO_EMAIL_DOMAIN = "@example.com"; // every demo employee has an email on this domain
const employeeNumber = (i) => `EMP-${1000 + i}`; // EMP-1001, EMP-1002, ...

// A stable id for each demo employee (a UUID made from their number), so re-creating them after --reset gives the same
// ids and the locked payroll runs made earlier still point at the right people.
const demoEmployeeId = (number) => {
  const h = crypto.createHash("sha1").update(`payroll-pro-demo-employee:${number}`).digest();
  h[6] = (h[6] & 0x0f) | 0x50; // version 5
  h[8] = (h[8] & 0x3f) | 0x80; // RFC 4122 variant
  const x = h.subarray(0, 16).toString("hex");
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`;
};

const POSITIONS = [
  { title: "Chief Executive Officer", department: "Executive", range: [1800000, 2600000] },
  { title: "Operations Manager", department: "Operations", range: [750000, 1100000] },
  { title: "Finance Manager", department: "Finance", range: [700000, 1000000] },
  { title: "Accountant", department: "Finance", range: [320000, 520000] },
  { title: "HR Officer", department: "Human Resources", range: [280000, 450000] },
  { title: "Software Engineer", department: "Engineering", range: [500000, 950000] },
  { title: "Sales Executive", department: "Sales", range: [250000, 480000] },
  { title: "Customer Support Agent", department: "Customer Care", range: [150000, 260000] },
  { title: "Logistics Coordinator", department: "Operations", range: [220000, 360000] },
  { title: "Office Assistant", department: "Administration", range: [90000, 150000] },
];

// The app stores deductions as percentages, so every demo deduction is a percentage.
// (PAYE income tax is the per-employee tax rate, so it is not repeated here.)
const DEDUCTION_TYPES = [
  { name: "Pension (Employee)", description: "Optional extra pension saving on top of the statutory pension", defaultPercentage: 3 },
  { name: "NHF Contribution", description: "National Housing Fund", defaultPercentage: 2.5 },
  { name: "Health Insurance", description: "Staff health insurance (HMO) premium", defaultPercentage: 1.5 },
  { name: "Cooperative Society", description: "Monthly cooperative savings", defaultPercentage: 5 },
  { name: "Staff Loan Repayment", description: "Repayment of salary advance or loan", defaultPercentage: 10 },
  { name: "Union Dues", description: "Staff union dues", defaultPercentage: 1 },
  { name: "Life Assurance", description: "Group life assurance premium", defaultPercentage: 0.5, isActive: false },
];

const FIRST = [
  "Chinedu", "Adaeze", "Oluwaseun", "Folake", "Ibrahim", "Aisha", "Emeka", "Ngozi", "Tunde", "Yetunde",
  "Musa", "Hauwa", "Chukwuemeka", "Blessing", "Femi", "Amaka", "Segun", "Funmilayo", "Uche", "Zainab",
  "Obinna", "Kehinde", "Bola", "Ifeoma", "Sani", "Halima", "Kelechi", "Temitope", "Damilola", "Nneka",
  "Abubakar", "Omolara", "Ikenna", "Titilayo", "Yusuf", "Chiamaka", "Adebayo", "Ebere",
];
const LAST = [
  "Okafor", "Adeyemi", "Balogun", "Nwosu", "Abdullahi", "Okonkwo", "Bello", "Eze", "Ogunleye", "Lawal",
  "Ibe", "Danjuma", "Afolabi", "Chukwu", "Mohammed", "Oyelaran", "Udoh", "Olawale", "Nnamdi", "Sule",
  "Akinola", "Igwe", "Salami", "Onyeka", "Garba", "Fashola", "Anyanwu", "Ajayi", "Umar", "Obi",
  "Adekunle", "Okoye", "Yakubu", "Ogbu", "Ademola", "Nwachukwu", "Hassan", "Olatunji",
];
const PHONE_PREFIXES = ["0803", "0805", "0806", "0810", "0813", "0802", "0809", "0703", "0816", "0903"];
const RAISE_REASONS = ["Annual review", "Performance increase", "Promotion", "Cost of living adjustment", "Role expansion"];

// The same defaults migration 005 creates (found by name, so nothing is duplicated).
const LEAVE_TYPES = [
  { name: "Annual Leave", isPaid: true, defaultDays: 20 },
  { name: "Sick Leave", isPaid: true, defaultDays: 12 },
  { name: "Unpaid Leave", isPaid: false, defaultDays: null },
  { name: "Maternity Leave", isPaid: true, defaultDays: 60 },
  { name: "Paternity Leave", isPaid: true, defaultDays: 10 },
];
const LEAVE_REASONS = {
  "Annual Leave": ["Family vacation", "Travelling home for the holidays", "Rest and personal time", "Wedding in the family", "Relocating house"],
  "Sick Leave": ["Malaria, doctor's note provided", "Medical appointment", "Recovering from flu", "Dental surgery"],
  "Unpaid Leave": ["Personal matters", "Extended family trip", "Professional exam preparation", "Family emergency"],
};
const REJECT_NOTES = ["Month-end closing, please pick another week", "Too many people already away that week"];

const EMPLOYEE_COUNT = 34;
const INACTIVE_COUNT = 6;

// ---------- small helpers ----------
const rng = (() => {
  let s = 20261208; // fixed seed: the same data every run
  return () => {
    s |= 0; s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
})();
const rand = (a, b) => a + rng() * (b - a);
const randInt = (a, b) => Math.floor(rand(a, b + 1));
const choice = (arr) => arr[Math.floor(rng() * arr.length)];
const chance = (p) => rng() < p;
const roundTo = (n, step) => Math.round(n / step) * step;

const DAY = 86400000;
const now = new Date();
const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (d, n) => new Date(d.getTime() + n * DAY);
const daysAgo = (n) => addDays(now, -n);

const must = (schema, data, label) => {
  const r = validate(data, schema);
  if (r.error) throw new Error(`Seed data failed validation (${label}): ${r.error}`);
  return r.value;
};

// ---------- guards ----------
const confirmTarget = async () => {
  if (process.env.NODE_ENV === "production" && !args.has("--allow-production")) {
    console.error("Refusing to run: NODE_ENV is 'production'. Pass --allow-production if you really mean it.");
    process.exit(1);
  }
  const host = new URL(process.env.SUPABASE_URL).host;
  const action = args.has("--clean") ? "DELETE the demo data from" : args.has("--reset") ? "RESET the demo data in" : "add demo data to";
  console.log(`About to ${action} Supabase project: ${host}`);
  console.log("If your deployed site uses this same project, it will show this data too.");
  if (args.has("--yes")) return;
  if (!process.stdin.isTTY) {
    console.error("Not an interactive terminal. Re-run with --yes to confirm.");
    process.exit(1);
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = (await rl.question("Type 'yes' to continue: ")).trim().toLowerCase();
  rl.close();
  if (answer !== "yes") {
    console.log("Cancelled. Nothing was changed.");
    process.exit(0);
  }
};

// ---------- clean ----------
// Removes employees made by the first version of this script (numbered SEED-xxxx).
const removeLegacy = async () =>
  unwrap(await supabase.from("employees").delete().like("employee_number", `${LEGACY_PREFIX}%`).select("id")).length;

// Portal logins of the demo employees (the demo employee account) are removed with them. Needs migration 006; skipped if it has not been run.
const removeDemoPortalLogins = async (numbers) => {
  const emps = unwrap(await supabase.from("employees").select("id").in("employee_number", numbers).ilike("email", `%${DEMO_EMAIL_DOMAIN}`));
  if (!emps.length) return;
  const { data, error } = await supabase.from("employee_accounts").select("user_id").in("employee_id", emps.map((e) => e.id));
  if (error) {
    if (["42P01", "PGRST205"].includes(error.code)) return; // portal table not created yet
    throw error;
  }
  if (data.length) unwrap(await supabase.from("users").delete().in("id", data.map((r) => r.user_id)));
};

const clean = async () => {
  // Deleting an employee also deletes their deductions and salary history (ON DELETE CASCADE).
  // An employee is only removed if its number is on the demo list AND its email is a demo email,
  // so a real employee who happens to have the number EMP-1001 is left alone.
  const numbers = Array.from({ length: EMPLOYEE_COUNT }, (_, i) => employeeNumber(i + 1));
  await removeDemoPortalLogins(numbers);
  const removedEmployees =
    unwrap(
      await supabase.from("employees").delete().in("employee_number", numbers).ilike("email", `%${DEMO_EMAIL_DOMAIN}`).select("id")
    ).length + (await removeLegacy());

  // Positions and deduction types are only removed if nothing else still uses them.
  let removedPositions = 0;
  for (const p of POSITIONS) {
    const pos = unwrap(await supabase.from("positions").select("id").eq("title", p.title).maybeSingle());
    if (!pos) continue;
    const { count } = await supabase.from("employees").select("id", { count: "exact", head: true }).eq("position_id", pos.id);
    if (!count) {
      unwrap(await supabase.from("positions").delete().eq("id", pos.id));
      removedPositions++;
    }
  }
  let removedTypes = 0;
  for (const t of DEDUCTION_TYPES) {
    const dt = unwrap(await supabase.from("deduction_types").select("id").eq("name", t.name).maybeSingle());
    if (!dt) continue;
    const { count } = await supabase.from("employee_deductions").select("id", { count: "exact", head: true }).eq("deduction_type_id", dt.id);
    if (!count) {
      unwrap(await supabase.from("deduction_types").delete().eq("id", dt.id));
      removedTypes++;
    }
  }
  // the demo tax rules (locked runs keep their own copy); ignore a missing table if migration 007 is not run yet
  const { error: rulesError } = await supabase.from("tax_rule_sets").delete().eq("preset_key", DEMO_RULES_KEY);
  if (rulesError && !["42P01", "PGRST205"].includes(rulesError.code)) throw rulesError;
  console.log(`Removed ${removedEmployees} demo employees, ${removedPositions} positions, ${removedTypes} deduction types.`);
};

// ---------- seed ----------
const ensurePositions = async () => {
  const byTitle = {};
  for (const p of POSITIONS) {
    const row = must(positionSchema, { title: p.title, department: p.department }, `position ${p.title}`);
    let rec = unwrap(await supabase.from("positions").select("*").eq("title", row.title).maybeSingle());
    if (!rec) rec = unwrap(await supabase.from("positions").insert({ title: row.title, department: row.department }).select().single());
    byTitle[p.title] = { id: rec.id, range: p.range };
  }
  return byTitle;
};

const ensureDeductionTypes = async () => {
  const byName = {};
  for (const t of DEDUCTION_TYPES) {
    const v = must(deductionTypeSchema, t, `deduction type ${t.name}`);
    let rec = unwrap(await supabase.from("deduction_types").select("*").eq("name", v.name).maybeSingle());
    if (!rec) {
      rec = unwrap(
        await supabase
          .from("deduction_types")
          .insert({
            name: v.name,
            description: v.description,
            default_percentage: v.defaultPercentage,
            is_active: v.isActive ?? true,
          })
          .select()
          .single()
      );
    }
    byName[t.name] = { id: rec.id, pct: t.defaultPercentage };
  }
  return byName;
};

const buildEmployees = (positions) => {
  const titles = Object.keys(positions);
  // Weighted so the company has one CEO and a handful of managers, mostly staff-level roles.
  const plan = [
    "Chief Executive Officer", "Operations Manager", "Finance Manager",
    ...Array.from({ length: EMPLOYEE_COUNT - 3 }, () =>
      choice(titles.filter((t) => !["Chief Executive Officer", "Operations Manager", "Finance Manager"].includes(t)))
    ),
  ];
  const usedNames = new Set();
  const inactiveIdx = new Set();
  while (inactiveIdx.size < INACTIVE_COUNT) inactiveIdx.add(randInt(3, EMPLOYEE_COUNT - 1)); // never the top three

  return plan.map((title, i) => {
    let first, last, key;
    do {
      first = choice(FIRST); last = choice(LAST); key = `${first} ${last}`;
    } while (usedNames.has(key));
    usedNames.add(key);

    const pos = positions[title];
    const active = !inactiveIdx.has(i);
    const hire = daysAgo(randInt(active ? 60 : 500, active ? 2200 : 2000));
    const leave = active ? null : addDays(hire, randInt(240, Math.max(260, Math.floor((now - hire) / DAY) - 20)));

    // Salary history: starting salary, then 0-3 raises spread between hire and now (or the leaving date).
    const end = leave && leave < now ? leave : now;
    const start = roundTo(rand(pos.range[0], pos.range[0] + (pos.range[1] - pos.range[0]) * 0.55), 5000);
    const history = [{ effectiveDate: iso(hire), newSalary: start, reason: "Initial salary", previousSalary: null }];
    const spanDays = Math.floor((end - hire) / DAY);
    let salary = start;
    const raises = spanDays > 200 ? Math.min(randInt(0, 3), Math.floor(spanDays / 180)) : 0;
    const offsets = Array.from({ length: raises }, () => randInt(120, spanDays - 30)).sort((a, b) => a - b);
    offsets.forEach((o, k) => {
      if (k > 0 && o - offsets[k - 1] < 90) return;
      const next = roundTo(Math.min(pos.range[1], salary * (1 + rand(0.05, 0.14))), 5000);
      if (next <= salary) return;
      history.push({ effectiveDate: iso(addDays(hire, o)), newSalary: next, previousSalary: salary, reason: choice(RAISE_REASONS) });
      salary = next;
    });

    return {
      index: i + 1,
      title, first, last, active, hire, leave, history,
      taxRate: roundTo(rand(5, 24), 0.5),
      phone: `${choice(PHONE_PREFIXES)}${String(randInt(0, 9999999)).padStart(7, "0")}`,
    };
  });
};

const ATTENDANCE_MONTHS = 3; // full months before this one, plus this month up to yesterday

const ensureLeaveTypes = async () => {
  const byName = {};
  for (const t of LEAVE_TYPES) {
    const v = must(leaveTypeSchema, t, `leave type ${t.name}`);
    let rec = unwrap(await supabase.from("leave_types").select("*").ilike("name", v.name).maybeSingle());
    if (!rec) {
      rec = unwrap(
        await supabase.from("leave_types").insert({ name: v.name, is_paid: v.isPaid, default_days: v.defaultDays ?? null }).select().single()
      );
    }
    byName[t.name] = { id: rec.id, isPaid: rec.is_paid };
  }
  return byName;
};

// Demo leave requests (all three statuses, a few people away today, some unpaid leave last month so payslips show
// the deduction) and a daily register for the recent months. Needs the employees to have their database id.
const seedLeaveAndAttendance = async (employees) => {
  const types = await ensureLeaveTypes();
  const todayStr = iso(now);
  const monthStart = `${todayStr.slice(0, 7)}-01`;
  const prevMonthStart = iso(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)));
  const registerStart = iso(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - ATTENDANCE_MONTHS, 1)));
  const yesterday = iso(addDays(now, -1));

  const active = employees.filter((e) => e.active);
  const requests = []; // { employeeId, type, startDate, endDate, status, reason, note }
  const byEmployee = new Map();

  // Tries to add a request. Skips it when it would overlap that person's other leave, start before they were hired,
  // or contain no working day.
  const addRequest = (e, typeName, startDate, endDate, status, extra = {}) => {
    if (endDate < startDate || startDate < iso(e.hire)) return false;
    const days = workingDaysBetween(startDate, endDate);
    if (days < 1) return false;
    const list = byEmployee.get(e.id) ?? byEmployee.set(e.id, []).get(e.id);
    if (list.some((r) => rangesOverlap(r, { startDate, endDate }))) return false;
    const r = { employeeId: e.id, type: types[typeName], startDate, endDate, days, status, ...extra };
    list.push(r);
    requests.push(r);
    return true;
  };
  const randomWindow = (fromDaysAgo, toDaysAgo, length) => {
    const start = addDays(now, -randInt(toDaysAgo, fromDaysAgo));
    return [iso(start), iso(addDays(start, length - 1))];
  };

  // Two people are away today, one on annual leave and one on sick leave.
  const awayToday = active.filter((e) => now - e.hire > 200 * DAY).slice(1, 3);
  if (awayToday[0]) addRequest(awayToday[0], "Annual Leave", iso(addDays(now, -2)), iso(addDays(now, 3)), "approved", { reason: "Family vacation" });
  if (awayToday[1]) addRequest(awayToday[1], "Sick Leave", iso(addDays(now, -1)), iso(addDays(now, 1)), "approved", { reason: "Recovering from flu" });

  // A few people took unpaid leave last month, so that month's payslips show the deduction line.
  const lastMonthDays = eachDay(prevMonthStart, iso(addDays(new Date(`${monthStart}T00:00:00Z`), -1))).filter((d) => isWorkingDay(d));
  active
    .filter((e) => !awayToday.includes(e) && now - e.hire > 90 * DAY)
    .slice(3, 7)
    .forEach((e, i) => {
      const startIdx = 4 + i * 4;
      const len = 1 + (i % 3);
      const slice = lastMonthDays.slice(startIdx, startIdx + len);
      if (slice.length) addRequest(e, "Unpaid Leave", slice[0], slice.at(-1), "approved", { reason: choice(LEAVE_REASONS["Unpaid Leave"]) });
    });

  for (const e of active) {
    const tenure = Math.floor((now - e.hire) / DAY);
    if (tenure > 150 && chance(0.55)) {
      const [a, b] = randomWindow(Math.min(tenure - 5, 170), 20, randInt(3, 8) + 2);
      addRequest(e, "Annual Leave", a, b, "approved", { reason: choice(LEAVE_REASONS["Annual Leave"]) });
    }
    if (tenure > 60 && chance(0.3)) {
      const [a, b] = randomWindow(Math.min(tenure - 5, 100), 8, randInt(1, 3));
      addRequest(e, "Sick Leave", a, b, "approved", { reason: choice(LEAVE_REASONS["Sick Leave"]) });
    }
    if (chance(0.22)) {
      const start = addDays(now, randInt(8, 70));
      addRequest(e, "Annual Leave", iso(start), iso(addDays(start, randInt(3, 8))), "pending", { reason: choice(LEAVE_REASONS["Annual Leave"]) });
    }
    if (tenure > 100 && chance(0.1)) {
      const [a, b] = randomWindow(Math.min(tenure - 5, 120), 15, randInt(2, 5));
      addRequest(e, "Annual Leave", a, b, "rejected", { reason: choice(LEAVE_REASONS["Annual Leave"]), note: choice(REJECT_NOTES) });
    }
  }
  // make sure there is at least one pending request to approve
  if (!requests.some((r) => r.status === "pending")) {
    const e = active[active.length - 1];
    addRequest(e, "Annual Leave", iso(addDays(now, 14)), iso(addDays(now, 18)), "pending", { reason: "Family vacation" });
  }

  const rows = requests.map((r) => ({
    employee_id: r.employeeId,
    leave_type_id: r.type.id,
    start_date: r.startDate,
    end_date: r.endDate,
    days: r.days,
    reason: r.reason ?? null,
    status: r.status,
    decided_at: r.status === "pending" ? null : addDays(new Date(`${r.startDate}T09:00:00Z`), -randInt(3, 12)).toISOString(),
    decision_note: r.note ?? null,
  }));
  for (let i = 0; i < rows.length; i += 500) unwrap(await supabase.from("leave_requests").insert(rows.slice(i, i + 500)));

  // Register: everyone present on most working days, a few late, the odd absence. Days of approved leave are not
  // stored (the app shows them as leave). Today and later stay empty.
  const approved = requests.filter((r) => r.status === "approved");
  const days = eachDay(registerStart, yesterday).filter((d) => isWorkingDay(d));
  const marks = [];
  for (const e of active) {
    const mine = approved.filter((r) => r.employeeId === e.id);
    // habitual late-comers / the odd absentee, so the grid has some variety
    const lateRate = chance(0.2) ? 0.12 : 0.03;
    for (const d of days) {
      if (d < iso(e.hire)) continue;
      if (mine.some((r) => r.startDate <= d && d <= r.endDate)) continue;
      const x = rng();
      const status = x < 0.008 ? "absent" : x < 0.008 + lateRate ? "late" : "present";
      marks.push({ employee_id: e.id, work_date: d, status });
    }
  }
  for (let i = 0; i < marks.length; i += 500) {
    unwrap(await supabase.from("attendance_records").upsert(marks.slice(i, i + 500), { onConflict: "employee_id,work_date" }));
  }

  return {
    requests: rows.length,
    approved: approved.length,
    pending: requests.filter((r) => r.status === "pending").length,
    rejected: requests.filter((r) => r.status === "rejected").length,
    attendance: marks.length,
  };
};

// The demo tax rules: income tax bands with a tax-free allowance, plus statutory pension and social security with an
// employer share. Only created when there are no tax rules yet, so it never overwrites rules you set up yourself.
// Amounts suit the demo salaries; they are an example, not any country's real rules.
const DEMO_RULES_KEY = "seed-demo";
const seedTaxRules = async () => {
  if ((await TaxRuleSet.list()).length) return "kept your existing tax rules";
  const parsed = validateRuleSet({
    name: "Standard rules (demo)",
    description: "Demo rules created by the seed script: tax bands with an allowance, statutory pension and social security. An example, not legal advice.",
    effectiveFrom: `${now.getUTCFullYear() - 1}-01-01`,
    isActive: true,
    taxMethod: "progressive",
    annualAllowance: 800000,
    brackets: [
      { from: 0, to: 3000000, rate: 10 },
      { from: 3000000, to: 12000000, rate: 18 },
      { from: 12000000, to: null, rate: 24 },
    ],
    contributions: [
      { name: "Pension", type: "percentage", employeeValue: 8, employerValue: 10, baseCap: null, reducesTaxableIncome: true },
      { name: "Social security", type: "percentage", employeeValue: 1, employerValue: 2, baseCap: 500000, reducesTaxableIncome: false },
    ],
  });
  if (parsed.error) throw new Error(`demo tax rules: ${parsed.error}`);
  try {
    await TaxRuleSet.create(parsed.value, { isExample: true, presetKey: DEMO_RULES_KEY });
  } catch (error) {
    if (error?.code === "42P01" || error?.code === "PGRST205") throw new Error("Run migration 007_tax_rules.sql in Supabase first, then run the seed again.");
    throw error;
  }
  return "created the demo tax rules";
};

// Locks a payroll run for each of the last three full months that has none yet, so payslips exist.
// Uses the same calculation as "Create run" + "Lock" on the Payroll Runs page (attendance and leave included).
const seedPayrollRuns = async () => {
  const created = [];
  for (let back = 3; back >= 1; back--) {
    const asOf = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 15));
    const period = asOf.toISOString().slice(0, 7);
    if (await PayrollRun.findByPeriod(period)) continue; // already run (draft or locked): leave it alone
    const snapshot = await takeSnapshot(asOf);
    if (!snapshot.lines.length) continue;
    const user = { id: null, email: "payroll.admin@example.com" };
    const run = await PayrollRun.create({ period, snapshot, monthsPerYear: MONTHS_PER_YEAR, user });
    await PayrollRun.lock(run.id, user);
    created.push(period);
  }
  return created;
};

// ---------- payslip email log (Docker demo only: --demo-email-log) ----------
// Shows what the "Email payslips" card looks like with some history: most payslips of the newest locked run "sent" by the
// FAKE sender (nothing is ever delivered), one failed, and the last few not sent yet so the demo can send them live.
// Only the demo server asks for this. On the real site the log starts empty, because nothing was really sent.
const seedEmailLog = async () => {
  try {
    const locked = await PayrollRun.listLocked();
    const run = locked.at(-1);
    if (!run) return "skipped (no locked run)";
    if (unwrap(await supabase.from("email_jobs").select("id").eq("run_id", run.id).limit(1)).length) return "already there";
    const lines = (await PayrollRun.lines(run.id)).filter((l) => l.employeeNumber.startsWith("EMP-"));
    const employees = new Map((await Employee.find()).map((e) => [e.id, e]));
    const send = lines.filter((l) => employees.get(l.employeeId)?.email).slice(0, Math.max(0, lines.length - 4));
    const month = new Date(`${run.period}-15T00:00:00Z`).toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
    const rows = send.map((l, i) => {
      const failed = i % 11 === 5;
      const at = new Date(Date.now() - (send.length - i) * 4000).toISOString();
      const fileName = `payslip-${l.employeeNumber}-${run.period}.pdf`;
      const mail = payslipEmail({ name: l.employeeName, monthName: month, fileName });
      return {
        kind: "payslip", status: failed ? "failed" : "sent", run_id: run.id, period: run.period, employee_id: l.employeeId, to_email: employees.get(l.employeeId).email, to_name: l.employeeName,
        subject: mail.subject, attempts: failed ? 3 : 1, max_attempts: 3, next_attempt_at: at, last_error: failed ? "Gave up after 3 tries: Could not reach Brevo (timed out). It will be tried again." : null,
        provider: failed ? null : "fake", provider_message_id: failed ? null : `fake-seed-${i + 1}`, queued_by_email: "demo.admin@payrollpro.example", sent_at: failed ? null : at, created_at: at,
        preview: failed ? null : { subject: mail.subject, text: mail.text, attachments: [{ name: fileName, bytes: 3300 }] },
      };
    });
    if (rows.length) unwrap(await supabase.from("email_jobs").insert(rows));
    return `${rows.filter((r) => r.status === "sent").length} sent, ${rows.filter((r) => r.status === "failed").length} failed for ${run.period}`;
  } catch (error) {
    if (/email_jobs|PGRST205|42P01|schema cache/i.test(`${error?.code} ${error?.message}`)) return "skipped (run migration 011_notifications_email.sql first)";
    throw error;
  }
};

// ---------- audit log ----------
// A few weeks of believable history, so the Audit Log page and the employees' History tab have something to show.
// The audit log is append-only (by design, the database refuses deletes), so --reset and --clean cannot remove
// these entries. They are only added once: if the demo actor already appears in the log, nothing is added again.
const AUDIT_ACTOR = "demo.admin@payrollpro.example";
const seedAuditLog = async (employees, lockedRuns) => {
  try {
    if (await AuditLog.hasSeed(AUDIT_ACTOR)) return "demo history already in the log (kept: the log is append-only)";
  } catch (error) {
    if (["42P01", "PGRST205"].includes(error?.code)) return "skipped (run migration 008_audit_log.sql first)";
    throw error;
  }
  const at = (daysBack, hour = 9, minute = 0) => {
    const d = new Date(now.getTime() - daysBack * DAY);
    d.setUTCHours(hour, minute, 0, 0);
    return d.toISOString();
  };
  const actors = [
    { actorEmail: AUDIT_ACTOR, actorRole: "admin" },
    { actorEmail: "payroll.admin@payrollpro.example", actorRole: "admin" },
  ];
  const active = employees.filter((e) => e.active && e.title !== "Chief Executive Officer");
  const label = (e) => `${e.first} ${e.last} (#${employeeNumber(e.index)})`;
  const idOf = (e) => demoEmployeeId(employeeNumber(e.index));
  const entries = [];
  const add = (who, daysBack, hour, e) => entries.push({ ...actors[who], createdAt: at(daysBack, hour, (entries.length * 7) % 60), ...e });
  const money = (n) => Number(n).toLocaleString("en-US");

  // Sign-ins
  [[0, 0, 8], [1, 1, 9], [2, 0, 8], [4, 1, 14], [6, 0, 9], [9, 0, 8], [13, 1, 10], [20, 0, 9], [27, 0, 8]].forEach(([d, who, h]) =>
    add(who, d, h, { action: "auth.login", entityType: "user", entityLabel: actors[who].actorEmail, summary: `${actors[who].actorEmail} signed in` })
  );

  // Salary changes (the last raise in each person's history)
  active.filter((e) => e.history.length >= 2).slice(0, 6).forEach((e, i) => {
    const h = e.history[e.history.length - 1];
    add(i % 2, 3 + i * 5, 11, {
      action: "salary.add", entityType: "salary", entityLabel: label(e), employeeId: idOf(e),
      summary: `Salary of ${label(e)} set to ${money(h.newSalary)} (was ${money(h.previousSalary)}), effective ${h.effectiveDate}`,
      changes: { previousSalary: { to: h.previousSalary }, newSalary: { to: h.newSalary }, effectiveDate: { to: h.effectiveDate }, reason: { to: h.reason } },
    });
  });

  // Edits, deactivation, portal login
  active.slice(6, 10).forEach((e, i) => {
    const phone = `+234 80${(i + 3) % 10} 000 ${String(1000 + i * 111)}`;
    add(0, 4 + i * 6, 15, {
      action: "employee.update", entityType: "employee", entityLabel: label(e), employeeId: idOf(e),
      summary: `Edited ${label(e)}: phone`, changes: { phone: { from: e.phone ?? null, to: phone } },
    });
  });
  const inactive = employees.filter((e) => !e.active).slice(0, 2);
  inactive.forEach((e, i) =>
    add(1, 11 + i * 9, 16, {
      action: "employee.deactivate", entityType: "employee", entityLabel: label(e), employeeId: idOf(e),
      summary: `Deactivated ${label(e)}`, changes: { isActive: { from: true, to: false } },
    })
  );
  const portalEmployee = active[10] ?? active[0];
  add(0, 16, 10, {
    action: "portal_account.create", entityType: "portal_account", entityLabel: label(portalEmployee), employeeId: idOf(portalEmployee),
    summary: `Created a portal login for ${label(portalEmployee)}`, changes: { mustChangePassword: { to: true } }, metadata: { temporaryPasswordGenerated: true },
  });

  // Staff users (invites and role changes; temporary passwords are never recorded)
  add(0, 21, 9, {
    action: "user.invite", entityType: "user", entityLabel: "hr.demo@payrollpro.example", summary: "Invited Hana Demo (hr.demo@payrollpro.example) as HR",
    changes: { fullName: { to: "Hana Demo" }, email: { to: "hr.demo@payrollpro.example" }, role: { to: "hr" } }, metadata: { oneTimeLogin: true },
  });
  add(1, 12, 11, {
    action: "user.role_change", entityType: "user", entityLabel: "payroll.admin@payrollpro.example", summary: "Changed the role of payroll.admin@payrollpro.example from HR to Administrator",
    changes: { role: { from: "hr", to: "admin" } },
  });

  // Leave decisions
  active.slice(11, 15).forEach((e, i) => {
    const approve = i !== 2;
    add(approve ? 0 : 1, 2 + i * 7, 13, {
      action: approve ? "leave_request.approve" : "leave_request.reject", entityType: "leave_request", entityLabel: `Annual leave for ${label(e)}`, employeeId: idOf(e),
      summary: `${approve ? "Approved" : "Rejected"} Annual leave for ${label(e)} (${3 + i} days)`, changes: { status: { from: "pending", to: approve ? "approved" : "rejected" } },
      metadata: approve ? null : { note: "Busy period, please choose other dates" },
    });
  });

  // Setup changes
  add(0, 19, 9, { action: "position.create", entityType: "position", entityLabel: "Operations Manager", summary: "Added position Operations Manager", changes: { title: { to: "Operations Manager" }, department: { to: "Operations" } } });
  add(1, 23, 12, { action: "deduction_type.update", entityType: "deduction_type", entityLabel: "Health Insurance", summary: "Edited deduction type Health Insurance: default percentage", changes: { defaultPercentage: { from: 2, to: 2.5 } } });
  add(0, 25, 10, { action: "tax_rule.update", entityType: "tax_rule", entityLabel: "Standard rules (demo)", summary: "Edited tax rule set Standard rules (demo): flat rate", changes: { flatRate: { from: 18, to: 20 } } });
  add(1, 8, 17, { action: "attendance.mark", entityType: "attendance", entityLabel: "12 employees", summary: "Marked present for 12 employees, last Friday (12 days)", metadata: { status: "present", saved: 12, employees: 12 } });

  // Payroll runs (the locked runs the seed creates)
  lockedRuns.forEach((period, i) => {
    const name = new Date(`${period}-15T00:00:00Z`).toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
    const back = Math.max(1, 28 * (lockedRuns.length - i) - 22);
    add(0, back + 1, 10, { action: "payroll_run.create", entityType: "payroll_run", entityLabel: name, summary: `Created the draft payroll run for ${name}`, metadata: { period } });
    add(0, back, 16, { action: "payroll_run.lock", entityType: "payroll_run", entityLabel: name, summary: `Locked the payroll run for ${name}. It can never be changed again`, metadata: { period } });
  });

  entries.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  await AuditLog.createMany(entries);
  return `${entries.length} demo history entries (these stay: the log is append-only)`;
};

const seed = async () => {
  const legacy = await removeLegacy();
  if (legacy) console.log(`Removed ${legacy} older SEED-xxxx demo employees so they are not duplicated.`);
  const positions = await ensurePositions();
  const types = await ensureDeductionTypes();
  const employees = buildEmployees(positions);

  // One employee gets a raise dated in the future, to show how upcoming changes look.
  const future = employees.find((e) => e.active && e.history.length >= 2 && e.title !== "Chief Executive Officer") || employees.find((e) => e.active);
  const last = future.history[future.history.length - 1];
  future.history.push({
    effectiveDate: iso(addDays(now, 21)),
    newSalary: roundTo(last.newSalary * 1.1, 5000),
    previousSalary: last.newSalary,
    reason: "Promotion (effective next month)",
  });

  let rowsDeductions = 0, rowsHistory = 0;
  for (const e of employees) {
    const number = employeeNumber(e.index);
    const existing = unwrap(await supabase.from("employees").select("email").eq("employee_number", number).maybeSingle());
    const isNew = !existing;
    if (existing && !String(existing.email || "").toLowerCase().endsWith(DEMO_EMAIL_DOMAIN)) {
      throw new Error(`Employee number ${number} already belongs to a real employee. Nothing more was changed; remove or renumber that employee first.`);
    }
    const current = pickCurrentSalary(e.history.map((h) => ({ ...h })), now) ?? e.history[0].newSalary;
    const body = must(
      employeeSchema,
      {
        employeeNumber: number,
        firstName: e.first,
        lastName: e.last,
        email: `${e.first}.${e.last}${DEMO_EMAIL_DOMAIN}`.toLowerCase(),
        phone: e.phone,
        position: positions[e.title].id,
        hireDate: iso(e.hire),
        isActive: e.active,
        baseSalary: current,
        taxRate: e.taxRate,
      },
      number
    );

    const emp = unwrap(
      await supabase
        .from("employees")
        .upsert(
          {
            ...(isNew ? { id: demoEmployeeId(number) } : {}), // only on insert: an existing row keeps the id it has
            employee_number: body.employeeNumber,
            first_name: body.firstName,
            last_name: body.lastName,
            email: body.email,
            phone: body.phone,
            position_id: body.position,
            hire_date: body.hireDate,
            is_active: body.isActive,
            base_salary: body.baseSalary,
            tax_rate: body.taxRate,
          },
          { onConflict: "employee_number" }
        )
        .select("id")
        .single()
    );

    // Children are rebuilt each run so re-running never duplicates anything.
    e.id = emp.id;
    unwrap(await supabase.from("leave_requests").delete().eq("employee_id", emp.id));
    unwrap(await supabase.from("attendance_records").delete().eq("employee_id", emp.id));
    unwrap(await supabase.from("salary_history").delete().eq("employee_id", emp.id));
    unwrap(await supabase.from("employee_deductions").delete().eq("employee_id", emp.id));

    const historyRows = e.history.map((h) => {
      const v = must(salaryHistorySchema, { newSalary: h.newSalary, effectiveDate: h.effectiveDate, reason: h.reason }, `${number} salary`);
      return { employee_id: emp.id, previous_salary: h.previousSalary, new_salary: v.newSalary, effective_date: v.effectiveDate, reason: v.reason };
    });
    unwrap(await supabase.from("salary_history").insert(historyRows));
    rowsHistory += historyRows.length;

    // Deductions with varied dates: most have NHF; some health, coop, loan, union. (Pension and social security
    // are statutory deductions in the demo tax rules, so they are not repeated here.)
    const planned = [];
    if (chance(0.85)) planned.push({ name: "NHF Contribution", start: addDays(e.hire, randInt(0, 90)) });
    if (chance(0.55)) planned.push({ name: "Health Insurance", start: addDays(e.hire, randInt(0, 30)), pct: choice([1, 1.5, 2]) });
    if (chance(0.35)) planned.push({ name: "Cooperative Society", start: daysAgo(randInt(60, 700)), pct: choice([3, 5, 7.5]) });
    if (chance(0.3)) {
      const start = daysAgo(randInt(20, 300));
      planned.push({ name: "Staff Loan Repayment", start, end: addDays(start, randInt(180, 400)), pct: choice([5, 7.5, 10, 12.5]) });
    }
    if (chance(0.2)) planned.push({ name: "Union Dues", start: addDays(e.hire, 60) });
    if (chance(0.15)) {
      // an old deduction that has already ended
      const start = daysAgo(randInt(500, 900));
      planned.push({ name: "Cooperative Society", start, end: addDays(start, randInt(120, 300)), pct: 4 });
    }
    // loan that has not started yet (shows up next month)
    if (e === future) planned.push({ name: "Staff Loan Repayment", start: addDays(now, 14), end: addDays(now, 14 + 270), pct: 8 });

    const dedRows = planned
      .filter((d) => d.start < (e.leave && e.leave < now ? e.leave : addDays(now, 400)))
      .map((d) => {
        let end = d.end || null;
        if (e.leave && e.leave < now && (!end || end > e.leave)) end = e.leave; // stop deductions when someone leaves
        const t = types[d.name];
        const v = must(
          employeeDeductionSchema,
          { deductionType: t.id, percentage: d.pct ?? t.pct, startDate: iso(d.start), endDate: end ? iso(end) : null },
          `${number} ${d.name}`
        );
        return {
          employee_id: emp.id,
          deduction_type_id: v.deductionType,
          percentage: v.percentage,
          start_date: v.startDate,
          end_date: v.endDate ?? null,
          is_active: true,
        };
      });
    if (dedRows.length) unwrap(await supabase.from("employee_deductions").insert(dedRows));
    rowsDeductions += dedRows.length;
  }

  const leaveStats = await seedLeaveAndAttendance(employees);
  const taxRulesNote = await seedTaxRules(); // before the runs, so the locked runs use them
  const lockedRuns = await seedPayrollRuns();
  const auditNote = await seedAuditLog(employees, lockedRuns);
  const emailNote = args.has("--demo-email-log") ? await seedEmailLog() : null;

  const inactive = employees.filter((e) => !e.active).length;
  console.log(
    `Seeded ${employees.length} employees (${employees.length - inactive} active, ${inactive} inactive), ` +
      `${POSITIONS.length} positions, ${DEDUCTION_TYPES.length} deduction types, ` +
      `${rowsDeductions} employee deductions, ${rowsHistory} salary history records ` +
      `(one future-dated raise: ${future.first} ${future.last}).`
  );
  console.log(
    `Leave: ${LEAVE_TYPES.length} leave types, ${leaveStats.requests} requests ` +
      `(${leaveStats.approved} approved, ${leaveStats.pending} pending, ${leaveStats.rejected} rejected), ` +
      `${leaveStats.attendance} attendance marks over the last ${ATTENDANCE_MONTHS} months.`
  );
  console.log(`Tax rules: ${taxRulesNote}.`);
  console.log(`Audit log: ${auditNote}.`);
  if (emailNote) console.log(`Payslip email log (demo sender): ${emailNote}.`);
  console.log(
    lockedRuns.length
      ? `Payroll: locked runs created for ${lockedRuns.join(", ")}.`
      : "Payroll: the last three months already have payroll runs, so none were added."
  );
};

// ---------- main ----------
try {
  await confirmTarget();
  if (args.has("--reset") || args.has("--clean")) await clean();
  if (!args.has("--clean")) await seed();
  console.log("Done.");
} catch (err) {
  console.error("Seed failed:", err?.message || err);
  process.exitCode = 1;
}
