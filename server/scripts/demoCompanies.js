// The demo companies the seed script (and the Docker demo) create: three companies in three currencies, so the company
// switcher, per-company money formatting (NGN / USD / JPY, which has no decimals) and the exchange-rate overview all have
// something to show. Salaries, names and statutory amounts are made up and sized for each currency. Not real tax rules.
//
// `scale` multiplies the base salary ranges (they are written in naira), `step` is what salaries are rounded to.
// `rates` = "1 <company currency> = rate <currency>", the administrator-typed exchange rates of that company.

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

// key = the role a deduction type plays (the seed picks deductions by key, the names differ per company)
const NGN_DEDUCTIONS = [
  { key: "primary", name: "NHF Contribution", description: "National Housing Fund", defaultPercentage: 2.5 },
  { key: "extra", name: "Pension (Employee)", description: "Optional extra pension saving on top of the statutory pension", defaultPercentage: 3 },
  { key: "health", name: "Health Insurance", description: "Staff health insurance (HMO) premium", defaultPercentage: 1.5 },
  { key: "coop", name: "Cooperative Society", description: "Monthly cooperative savings", defaultPercentage: 5 },
  { key: "loan", name: "Staff Loan Repayment", description: "Repayment of salary advance or loan", defaultPercentage: 10 },
  { key: "union", name: "Union Dues", description: "Staff union dues", defaultPercentage: 1 },
  { key: "unused", name: "Life Assurance", description: "Group life assurance premium", defaultPercentage: 0.5, isActive: false },
];
const USD_DEDUCTIONS = [
  { key: "primary", name: "Commuter Benefit", description: "Pre-tax transit pass contribution", defaultPercentage: 1.5 },
  { key: "extra", name: "Retirement Savings", description: "Extra retirement plan contribution", defaultPercentage: 3 },
  { key: "health", name: "Health Insurance", description: "Staff health plan premium", defaultPercentage: 2 },
  { key: "coop", name: "Credit Union", description: "Monthly credit union savings", defaultPercentage: 4 },
  { key: "loan", name: "Staff Loan Repayment", description: "Repayment of salary advance or loan", defaultPercentage: 8 },
  { key: "union", name: "Union Dues", description: "Staff union dues", defaultPercentage: 1 },
  { key: "unused", name: "Life Insurance", description: "Group life insurance premium", defaultPercentage: 0.5, isActive: false },
];
const JPY_DEDUCTIONS = [
  { key: "primary", name: "Employee Housing Fund", description: "Company housing savings plan", defaultPercentage: 1 },
  { key: "extra", name: "Pension Top-up", description: "Voluntary pension top-up", defaultPercentage: 2 },
  { key: "health", name: "Group Health Insurance", description: "Supplementary health insurance premium", defaultPercentage: 1.5 },
  { key: "coop", name: "Employee Savings", description: "Monthly employee savings plan", defaultPercentage: 3 },
  { key: "loan", name: "Staff Loan Repayment", description: "Repayment of salary advance or loan", defaultPercentage: 6 },
  { key: "union", name: "Union Dues", description: "Staff union dues", defaultPercentage: 1 },
  { key: "unused", name: "Group Life Insurance", description: "Group life insurance premium", defaultPercentage: 0.5, isActive: false },
];

const NGN_FIRST = ["Chinedu", "Adaeze", "Oluwaseun", "Folake", "Ibrahim", "Aisha", "Emeka", "Ngozi", "Tunde", "Yetunde", "Musa", "Hauwa", "Chukwuemeka", "Blessing", "Femi", "Amaka", "Segun", "Funmilayo", "Uche", "Zainab", "Obinna", "Kehinde", "Bola", "Ifeoma", "Sani", "Halima", "Kelechi", "Temitope", "Damilola", "Nneka", "Abubakar", "Omolara", "Ikenna", "Titilayo", "Yusuf", "Chiamaka", "Adebayo", "Ebere"];
const NGN_LAST = ["Okafor", "Adeyemi", "Balogun", "Nwosu", "Abdullahi", "Okonkwo", "Bello", "Eze", "Ogunleye", "Lawal", "Ibe", "Danjuma", "Afolabi", "Chukwu", "Mohammed", "Oyelaran", "Udoh", "Olawale", "Nnamdi", "Sule", "Akinola", "Igwe", "Salami", "Onyeka", "Garba", "Fashola", "Anyanwu", "Ajayi", "Umar", "Obi", "Adekunle", "Okoye", "Yakubu", "Ogbu", "Ademola", "Nwachukwu", "Hassan", "Olatunji"];
const US_FIRST = ["Olivia", "Liam", "Emma", "Noah", "Ava", "Elijah", "Sophia", "Lucas", "Mia", "Mason", "Amelia", "Ethan", "Harper", "Logan", "Evelyn", "James", "Abigail", "Henry", "Ella", "Jack", "Grace", "Owen", "Chloe", "Wyatt", "Zoe", "Caleb", "Nora", "Isaac", "Lily", "Dylan", "Hannah", "Aaron", "Maya", "Carter", "Ruby", "Julian", "Claire", "Miles"];
const US_LAST = ["Anderson", "Brooks", "Carter", "Dawson", "Ellis", "Foster", "Grant", "Hayes", "Irwin", "Jensen", "Keller", "Lawson", "Morgan", "Nolan", "Owens", "Parker", "Quinn", "Reed", "Sutton", "Turner", "Underwood", "Vaughn", "Walker", "Young", "Abbott", "Bishop", "Coleman", "Dalton", "Everett", "Fletcher", "Gibson", "Harper", "Ingram", "Jordan", "Kendall", "Lowell", "Mercer", "Nash"];
const JP_FIRST = ["Haruto", "Yui", "Sota", "Hina", "Ren", "Aoi", "Yuto", "Mio", "Kaito", "Sakura", "Riku", "Rin", "Daiki", "Mei", "Takumi", "Yuna", "Shun", "Koharu", "Kenta", "Nanami", "Hayato", "Akari", "Ryota", "Misaki", "Naoki", "Saki", "Tatsuya", "Ayaka", "Kazuki", "Haruka", "Shota", "Emi", "Yuki", "Tomoya", "Chihiro", "Masato", "Kaori", "Daichi"];
const JP_LAST = ["Sato", "Suzuki", "Takahashi", "Tanaka", "Watanabe", "Ito", "Yamamoto", "Nakamura", "Kobayashi", "Kato", "Yoshida", "Yamada", "Sasaki", "Yamaguchi", "Matsumoto", "Inoue", "Kimura", "Hayashi", "Shimizu", "Yamazaki", "Mori", "Abe", "Ikeda", "Hashimoto", "Ishikawa", "Ogawa", "Goto", "Okada", "Hasegawa", "Murakami", "Kondo", "Ishii", "Saito", "Sakamoto", "Endo", "Aoki", "Fujita", "Nishimura"];

export const DEMO_COMPANIES = [
  {
    key: "eko", idKey: null, // null: employee ids are made exactly as before companies existed
    name: "Eko Logistics Ltd", legalName: "Eko Logistics Limited", country: "Nigeria", currency: "NGN", locale: "en-NG", address: "12 Marina Road, Lagos",
    scale: 1, step: 5000, positions: POSITIONS, deductions: NGN_DEDUCTIONS, first: NGN_FIRST, last: NGN_LAST,
    phone: (r) => `${["0803", "0805", "0806", "0810", "0813", "0802", "0809", "0703", "0816", "0903"][r(10)]}${String(r(10000000)).padStart(7, "0")}`,
    rates: { USD: 0.00065, EUR: 0.0006, JPY: 0.098 },
  },
  {
    key: "northwind", idKey: "northwind",
    name: "Northwind Studio Inc.", legalName: "Northwind Studio, Inc.", country: "United States", currency: "USD", locale: "en-US", address: "400 Market Street, Austin, TX",
    scale: 0.012, step: 50, positions: POSITIONS, deductions: USD_DEDUCTIONS, first: US_FIRST, last: US_LAST,
    phone: (r) => `+1 512 555 ${String(r(10000)).padStart(4, "0")}`,
    rates: { NGN: 1540, EUR: 0.92, JPY: 150 },
  },
  {
    key: "sakura", idKey: "sakura",
    name: "Sakura Foods KK", legalName: "Sakura Foods Kabushiki Kaisha", country: "Japan", currency: "JPY", locale: "ja-JP", address: "1-2-3 Chuo, Osaka",
    scale: 1.8, step: 1000, positions: POSITIONS, deductions: JPY_DEDUCTIONS, first: JP_FIRST, last: JP_LAST,
    phone: (r) => `090-${String(r(10000)).padStart(4, "0")}-${String(r(10000)).padStart(4, "0")}`,
    rates: { USD: 0.0067, NGN: 10.3, EUR: 0.0062 },
  },
];

export const DEMO_COMPANY_NAMES = DEMO_COMPANIES.map((c) => c.name);
