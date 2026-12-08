// Starter rule sets an admin can load as a starting point and then edit.
// They are EXAMPLES to show how rules are shaped: rates and thresholds change often and have many exceptions
// (filing status, regions, age, thresholds per pay period...). Check them against your local rules before using them for real pay.
// Amounts are per year, in the local currency. No country is built into the app itself.

export const TAX_PRESETS = [
  {
    key: "simple-flat",
    label: "Simple flat rate",
    summary: "One flat income tax rate and one pension-style deduction. The easiest way to start.",
    ruleSet: {
      name: "Simple flat rate (example)",
      description: "Example only: a 15% flat income tax and a 5% / 5% pension. Edit it to match your own rules.",
      taxMethod: "flat",
      flatRate: 15,
      annualAllowance: 0,
      brackets: [],
      contributions: [
        { name: "Pension", type: "percentage", employeeValue: 5, employerValue: 5, baseCap: null, reducesTaxableIncome: true },
      ],
    },
  },
  {
    key: "progressive-example",
    label: "Progressive bands (generic)",
    summary: "Three income bands with a tax-free allowance, plus a social security deduction with a monthly cap.",
    ruleSet: {
      name: "Progressive bands (example)",
      description: "Example only: made-up numbers that show how bands, an allowance and a capped deduction work together.",
      taxMethod: "progressive",
      flatRate: 0,
      annualAllowance: 10000,
      brackets: [
        { from: 0, to: 30000, rate: 10 },
        { from: 30000, to: 80000, rate: 20 },
        { from: 80000, to: null, rate: 30 },
      ],
      contributions: [
        { name: "Social security", type: "percentage", employeeValue: 4, employerValue: 6, baseCap: 6000, reducesTaxableIncome: false },
        { name: "Pension", type: "percentage", employeeValue: 5, employerValue: 5, baseCap: null, reducesTaxableIncome: true },
      ],
    },
  },
  {
    key: "uk-example",
    label: "United Kingdom (simplified)",
    summary: "Income tax bands with a personal allowance, simplified National Insurance and a workplace pension.",
    ruleSet: {
      name: "United Kingdom (simplified example)",
      description:
        "Example only, simplified from the 2025/26 rules for England: personal allowance and three bands. National Insurance is shown as flat percentages (the real rules have thresholds), and the allowance is not tapered for high earners. Check gov.uk before real use.",
      taxMethod: "progressive",
      flatRate: 0,
      annualAllowance: 12570,
      brackets: [
        { from: 0, to: 37700, rate: 20 },
        { from: 37700, to: 125140, rate: 40 },
        { from: 125140, to: null, rate: 45 },
      ],
      contributions: [
        { name: "National Insurance (simplified)", type: "percentage", employeeValue: 8, employerValue: 15, baseCap: null, reducesTaxableIncome: false },
        { name: "Workplace pension", type: "percentage", employeeValue: 5, employerValue: 3, baseCap: null, reducesTaxableIncome: true },
      ],
    },
  },
  {
    key: "nigeria-example",
    label: "Nigeria (simplified)",
    summary: "Personal income tax bands and a contributory pension at 8% employee and 10% employer.",
    ruleSet: {
      name: "Nigeria (simplified example)",
      description:
        "Example only: personal income tax bands as in the Nigeria Tax Act (first 800,000 a year at 0%) and the contributory pension rates (8% employee, 10% employer). Pension here is worked out on gross pay, not only basic, housing and transport, and other reliefs are not modelled. Check with a tax professional before real use.",
      taxMethod: "progressive",
      flatRate: 0,
      annualAllowance: 0,
      brackets: [
        { from: 0, to: 800000, rate: 0 },
        { from: 800000, to: 3000000, rate: 15 },
        { from: 3000000, to: 12000000, rate: 18 },
        { from: 12000000, to: 25000000, rate: 21 },
        { from: 25000000, to: 50000000, rate: 23 },
        { from: 50000000, to: null, rate: 25 },
      ],
      contributions: [
        { name: "Pension", type: "percentage", employeeValue: 8, employerValue: 10, baseCap: null, reducesTaxableIncome: true },
      ],
    },
  },
];

export const findPreset = (key) => TAX_PRESETS.find((p) => p.key === key) || null;
