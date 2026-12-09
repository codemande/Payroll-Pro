// Unit tests for the email pieces that need no database: the Brevo request (against a stubbed fetch, nothing leaves the
// computer), the fake sender, the payslip PDF writer and the email wording.
import test, { beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { getMailer, resetMailer, setMailer, mailConfigured, MailError, brevoFailure, BREVO_URL } from "./mailer.js";
import { providerName, appUrl, dailyLimit, companyName, sender } from "./config.js";
import { buildPayslipPdf, money, monthLabel, taxLabel, deductionLabel, payslipFileName } from "./payslipPdf.js";
import { PdfDocument, textWidth, wrap } from "./pdf.js";
import { payslipEmail, notificationEmail, testEmail, absoluteLink } from "./templates.js";

const ENV_KEYS = ["MAIL_PROVIDER", "BREVO_API_KEY", "MAIL_SENDER_EMAIL", "MAIL_SENDER_NAME", "MAIL_REPLY_TO", "MAIL_DAILY_LIMIT", "COMPANY_NAME", "APP_URL", "CLIENT_URL", "NODE_ENV"];
let saved;
let realFetch;
beforeEach(() => {
  saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  for (const k of ENV_KEYS) delete process.env[k];
  process.env.NODE_ENV = "test";
  realFetch = globalThis.fetch;
  resetMailer();
});
afterEach(() => {
  for (const k of ENV_KEYS) (saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k]));
  globalThis.fetch = realFetch;
  resetMailer();
});

const stubFetch = (handler) => {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init, body: init?.body ? JSON.parse(init.body) : null });
    return handler(calls.at(-1));
  };
  return calls;
};
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const brevoEnv = () => Object.assign(process.env, { MAIL_PROVIDER: "brevo", BREVO_API_KEY: "xkeysib-test-key", MAIL_SENDER_EMAIL: "payroll@example.test", MAIL_SENDER_NAME: "Acme Payroll" });

/* ---------- which sender ---------- */

test("provider: explicit setting wins; a key alone means Brevo; nothing means off", () => {
  assert.equal(providerName(), "off");
  process.env.BREVO_API_KEY = "k";
  assert.equal(providerName(), "brevo");
  process.env.MAIL_PROVIDER = "fake";
  assert.equal(providerName(), "fake");
  process.env.MAIL_PROVIDER = "nonsense";
  assert.equal(providerName(), "brevo", "an unknown value falls back to the automatic choice");
  delete process.env.BREVO_API_KEY;
  assert.equal(providerName(), "off");
});

test("config defaults: daily limit 300, app link from CLIENT_URL, company name", () => {
  assert.equal(dailyLimit(), 300);
  process.env.MAIL_DAILY_LIMIT = "50";
  assert.equal(dailyLimit(), 50);
  process.env.MAIL_DAILY_LIMIT = "-3";
  assert.equal(dailyLimit(), 300);
  process.env.MAIL_DAILY_LIMIT = "abc";
  assert.equal(dailyLimit(), 300);
  assert.equal(appUrl(), "http://localhost:5173");
  process.env.CLIENT_URL = "https://a.example/, https://b.example";
  assert.equal(appUrl(), "https://a.example");
  process.env.APP_URL = "https://pay.example///";
  assert.equal(appUrl(), "https://pay.example");
  assert.equal(companyName(), "PayrollPro");
  process.env.COMPANY_NAME = "Acme";
  assert.equal(companyName(), "Acme");
  assert.deepEqual(sender(), { email: "", name: "Acme" });
});

test("mailConfigured: Brevo needs both a key and a sender; the fake sender needs nothing; off is never configured", () => {
  assert.equal(mailConfigured(), false);
  process.env.MAIL_PROVIDER = "brevo";
  assert.equal(mailConfigured(), false);
  process.env.BREVO_API_KEY = "k";
  assert.equal(mailConfigured(), false, "sender address missing");
  process.env.MAIL_SENDER_EMAIL = "a@b.test";
  assert.equal(mailConfigured(), true);
  process.env.MAIL_PROVIDER = "fake";
  assert.equal(mailConfigured(), true);
});

/* ---------- Brevo ---------- */

test("Brevo: posts the documented request with the key in the api-key header and the PDF as base64", async () => {
  brevoEnv();
  process.env.MAIL_REPLY_TO = "hr@example.test";
  const calls = stubFetch(() => json(201, { messageId: "<abc@smtp-relay.brevo.com>" }));
  const result = await getMailer().send({
    to: { email: "ada@example.com", name: "Ada Obi" }, subject: "Hello", text: "Plain", html: "<p>Html</p>",
    attachments: [{ name: "slip.pdf", content: Buffer.from("%PDF-1.4 test") }],
  });
  assert.deepEqual(result, { messageId: "<abc@smtp-relay.brevo.com>" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, BREVO_URL);
  assert.equal(BREVO_URL, "https://api.brevo.com/v3/smtp/email");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.headers["api-key"], "xkeysib-test-key");
  assert.deepEqual(calls[0].body, {
    sender: { name: "Acme Payroll", email: "payroll@example.test" },
    to: [{ email: "ada@example.com", name: "Ada Obi" }],
    subject: "Hello", textContent: "Plain", htmlContent: "<p>Html</p>",
    replyTo: { email: "hr@example.test" },
    attachment: [{ name: "slip.pdf", content: Buffer.from("%PDF-1.4 test").toString("base64") }],
  });
});

test("Brevo: no attachment key when there is none; refuses to send without a key or sender", async () => {
  brevoEnv();
  const calls = stubFetch(() => json(201, { messageId: "1" }));
  await getMailer().send({ to: { email: "a@b.test" }, subject: "s", text: "t" });
  assert.equal("attachment" in calls[0].body, false);
  assert.equal("replyTo" in calls[0].body, false);
  delete process.env.MAIL_SENDER_EMAIL;
  await assert.rejects(() => getMailer().send({ to: { email: "a@b.test" }, subject: "s", text: "t" }), (e) => e.code === "EMAIL_NOT_CONFIGURED" && !e.retryable);
  assert.equal(calls.length, 1, "nothing was sent");
});

test("Brevo errors become plain messages, and only temporary ones are retryable", () => {
  const cases = [
    [401, {}, false, /API key/], [403, { message: "sender not valid" }, false, /sender not valid.*verified/], [400, { message: "bad email" }, false, /bad email/],
    [402, {}, true, /limit/], [429, {}, true, /rate limiting/], [500, {}, true, /HTTP 500/], [503, {}, true, /HTTP 503/], [418, {}, false, /HTTP 418/],
  ];
  for (const [status, body, retryable, text] of cases) {
    const e = brevoFailure(status, body);
    assert.ok(e instanceof MailError);
    assert.equal(e.retryable, retryable, `status ${status}`);
    assert.match(e.message, text, `status ${status}`);
    assert.equal(e.status, status);
  }
});

test("Brevo: an error answer throws the matching MailError; a network failure and a timeout are retryable", async () => {
  brevoEnv();
  stubFetch(() => json(401, { message: "Key not found", code: "unauthorized" }));
  await assert.rejects(() => getMailer().send({ to: { email: "a@b.test" }, subject: "s", text: "t" }), (e) => e.code === "BREVO_AUTH" && !e.retryable);
  stubFetch(() => { throw new TypeError("fetch failed"); });
  await assert.rejects(() => getMailer().send({ to: { email: "a@b.test" }, subject: "s", text: "t" }), (e) => e.code === "BREVO_NETWORK" && e.retryable);
  stubFetch(() => { const e = new Error("t"); e.name = "TimeoutError"; throw e; });
  await assert.rejects(() => getMailer().send({ to: { email: "a@b.test" }, subject: "s", text: "t" }), (e) => /timed out/.test(e.message) && e.retryable);
});

test("Brevo: the API key never appears in an error message", async () => {
  brevoEnv();
  stubFetch(() => json(403, { message: "denied" }));
  try {
    await getMailer().send({ to: { email: "a@b.test" }, subject: "s", text: "t" });
    assert.fail("should have thrown");
  } catch (e) {
    assert.doesNotMatch(e.message, /xkeysib/);
  }
});

/* ---------- fake and off ---------- */

test("fake sender: keeps the email and never touches the network", async () => {
  process.env.MAIL_PROVIDER = "fake";
  stubFetch(() => assert.fail("the fake sender must not use the network"));
  const mailer = getMailer();
  assert.equal(mailer.isFake, true);
  const r = await mailer.send({ to: { email: "ada@example.com" }, subject: "S", text: "T", attachments: [{ name: "a.pdf", content: Buffer.alloc(10) }] });
  assert.match(r.messageId, /^fake-/);
  assert.equal(mailer.outbox.length, 1);
  assert.deepEqual(mailer.outbox[0].attachments, [{ name: "a.pdf", bytes: 10 }]);
});

test("fake sender: @fail.example always fails, @flaky.example fails once", async () => {
  process.env.MAIL_PROVIDER = "fake";
  const mailer = getMailer();
  await assert.rejects(() => mailer.send({ to: { email: "x@fail.example" }, subject: "S", text: "T" }), (e) => !e.retryable);
  await assert.rejects(() => mailer.send({ to: { email: "x@flaky.example" }, subject: "S", text: "T" }), (e) => e.retryable);
  await mailer.send({ to: { email: "x@flaky.example" }, subject: "S", text: "T" });
});

test("off: every send is refused with EMAIL_NOT_CONFIGURED; setMailer overrides and resetMailer restores", async () => {
  await assert.rejects(() => getMailer().send({ to: { email: "a@b.test" }, subject: "s", text: "t" }), (e) => e.code === "EMAIL_NOT_CONFIGURED");
  const custom = { name: "custom", isFake: false, send: async () => ({ messageId: "x" }) };
  setMailer(custom);
  assert.equal(getMailer(), custom);
  assert.equal(mailConfigured(), true);
  resetMailer();
  assert.equal(getMailer().name, "off");
});

/* ---------- the PDF ---------- */

const RUN = { period: "2026-03", lockedAt: "2026-03-31T10:00:00Z", rules: { name: "Example rules" } };
const LINE = {
  employeeName: "Ada Obi", employeeNumber: "EMP-1001", positionTitle: "Cashier", department: "Retail", hireDate: "2020-01-15T00:00:00Z", taxRate: 10,
  gross: 1234.5, tax: 123.45, taxDetail: { method: "flat", rate: 10 }, deductions: [{ name: "Pension", percentage: 5, amount: 61.73 }], totalDeductions: 61.73,
  employerContributions: [{ name: "Employer pension", percentage: 8, amount: 98.76 }], employerTotal: 98.76, net: 1049.32,
  attendanceDeduction: 0, unpaidLeaveDays: 0, absentDays: 0, dailyRate: 0, workingDays: 22,
};

// A PDF is valid when "startxref" points at the xref table and every xref entry points at "N 0 obj"
const checkPdfStructure = (buf) => {
  const text = buf.toString("latin1");
  assert.ok(text.startsWith("%PDF-1.4"));
  assert.ok(text.trimEnd().endsWith("%%EOF"));
  const xrefAt = Number(/startxref\n(\d+)\n%%EOF/.exec(text)[1]);
  assert.ok(text.slice(xrefAt).startsWith("xref\n"));
  const entries = [...text.slice(xrefAt).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
  assert.ok(entries.length >= 5);
  entries.forEach((offset, i) => assert.ok(text.slice(offset).startsWith(`${i + 1} 0 obj`), `object ${i + 1} starts at its offset`));
  assert.equal(Number(/\/Size (\d+)/.exec(text)[1]), entries.length + 1);
  return text;
};

test("payslip PDF: a valid one-page PDF with the employee's figures", () => {
  const pdf = buildPayslipPdf({ run: RUN, line: LINE, company: "Acme Stores" });
  const text = checkPdfStructure(pdf);
  assert.match(text, /\/Count 1/);
  const shown = text.replace(/\\/g, ""); // the PDF escapes brackets with a backslash
  for (const s of ["Acme Stores", "Ada Obi", "EMP-1001", "March 2026", "$1,234.50", "$1,049.32", "Income tax (10% flat)", "Pension (5%)", "Employer pension (8%)", "Example rules"]) {
    assert.ok(shown.includes(s), `the PDF shows "${s}"`);
  }
});

test("payslip PDF: unpaid leave / absence shows as its own lines and gross is checked by hand", () => {
  const pdf = buildPayslipPdf({ run: RUN, line: { ...LINE, gross: 1000, attendanceDeduction: 200, unpaidLeaveDays: 1, absentDays: 1, dailyRate: 100, workingDays: 20 } });
  const text = checkPdfStructure(pdf).replace(/\\/g, "");
  assert.match(text, /Basic salary/);
  assert.match(text, /\$1,200.00/, "basic = gross + attendance deduction");
  assert.match(text, /Unpaid leave \/ absence deduction/);
  assert.match(text, /2 days \(1 unpaid leave, 1 absent\)/);
});

test("payslip PDF: odd characters cannot break the file (brackets, backslashes, non-Latin text)", () => {
  const pdf = buildPayslipPdf({ run: RUN, line: { ...LINE, employeeName: "Ada (Obi) \\ Жук — Ngé", deductions: [{ name: "Fund (a) \\b", percentage: null, amount: 1 }] } });
  const text = checkPdfStructure(pdf);
  assert.match(text, /Ada \\\(Obi\\\) \\\\ \?\?\? - Ng/);
});

test("payslip PDF: long employee names are cut to fit; no employer block when there are none", () => {
  const pdf = buildPayslipPdf({ run: RUN, line: { ...LINE, employeeName: "X".repeat(300), employerContributions: [] } });
  const text = checkPdfStructure(pdf);
  assert.doesNotMatch(text, /EMPLOYER CONTRIBUTIONS/);
  assert.doesNotMatch(text, /X{100}/);
});

test("PDF writer: pages, text width and wrapping", () => {
  const doc = new PdfDocument().addPage().text("A", 10, 10).addPage().text("B", 10, 10);
  assert.match(checkPdfStructure(doc.toBuffer()), /\/Count 2/);
  assert.ok(textWidth("iiii", 10) < textWidth("WWWW", 10));
  assert.ok(textWidth("abc", 10, true) > textWidth("abc", 10));
  const lines = wrap("one two three four five six seven eight nine ten", 10, 80);
  assert.ok(lines.length > 1);
  assert.ok(lines.every((l) => textWidth(l, 10) <= 80 + 1));
  assert.equal(lines.join(" "), "one two three four five six seven eight nine ten");
  assert.deepEqual(wrap("", 10, 80), []);
});

test("payslip wording helpers match the browser's", () => {
  assert.equal(money(1234.5), "$1,234.50");
  assert.equal(money(null), "$0.00");
  assert.equal(monthLabel("2026-01"), "January 2026");
  assert.equal(deductionLabel({ name: "Pension", percentage: 5 }), "Pension (5%)");
  assert.equal(deductionLabel({ name: "Levy", percentage: null }), "Levy");
  assert.equal(taxLabel({ taxDetail: { method: "none" } }), "Income tax");
  assert.equal(taxLabel({ taxDetail: { method: "progressive", taxableIncome: 1000 }, tax: 100 }), "Income tax (progressive, 10% effective)");
  assert.equal(taxLabel({ taxRate: 7 }), "Tax (7%)");
  assert.equal(payslipFileName({ employeeNumber: "EMP 1/2" }, "2026-03"), "payslip-EMP_1_2-2026-03.pdf");
});

/* ---------- the words ---------- */

test("payslip email: friendly, no amounts, links to the portal; HTML is escaped", () => {
  process.env.CLIENT_URL = "https://app.example.test";
  const mail = payslipEmail({ name: "Ada <script>", monthName: "March 2026", fileName: "p.pdf" });
  assert.equal(mail.subject, "Your payslip for March 2026");
  assert.match(mail.text, /^Hello Ada,/);
  assert.match(mail.text, /attached to this email as a PDF \(p\.pdf\)/);
  assert.match(mail.text, /https:\/\/app\.example\.test\/portal\/payslips/);
  assert.doesNotMatch(mail.text, /\$\s?\d/);
  assert.doesNotMatch(mail.html, /<script>/);
  assert.match(mail.html, /https:\/\/app\.example\.test\/portal\/payslips/);
  assert.match(payslipEmail({ name: "", monthName: "March 2026", fileName: "p.pdf" }).text, /^Hello there,/);
});

test("notification and test emails", () => {
  process.env.CLIENT_URL = "https://app.example.test";
  const n = notificationEmail({ title: "New leave request", body: "Ada asked for leave <b>", link: "/leave" });
  assert.equal(n.subject, "New leave request");
  assert.match(n.text, /Open it: https:\/\/app\.example\.test\/leave/);
  assert.match(n.html, /&lt;b&gt;/);
  assert.match(n.text, /turn them off on the Notifications page/);
  assert.equal(absoluteLink("/x"), "https://app.example.test/x");
  assert.equal(absoluteLink("x"), "https://app.example.test/x");
  assert.equal(absoluteLink(null), "https://app.example.test");
  const t = testEmail({ requestedBy: "boss@example.com" });
  assert.match(t.subject, /^Test email from /);
  assert.match(t.text, /boss@example\.com/);
});
