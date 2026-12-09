// Email settings, read from the environment each time (so tests and the demo server can change them).
//
//   MAIL_PROVIDER         brevo | fake | off.  Not set: brevo when BREVO_API_KEY is set, otherwise off.
//                         fake = the demo/test sender: nothing is ever sent, the email is kept for the UI to show.
//   BREVO_API_KEY         Brevo -> SMTP & API -> API keys (starts with xkeysib-). Never commit it.
//   MAIL_SENDER_EMAIL     the From address. On Brevo's free plan it must be a VERIFIED sender (Brevo -> Senders).
//   MAIL_SENDER_NAME      the From name (default: the company name)
//   MAIL_REPLY_TO         optional Reply-To address
//   MAIL_DAILY_LIMIT      emails per day the app may send (default 300 = Brevo's free plan). The rest wait for tomorrow.
//   COMPANY_NAME          shown in emails and payslip PDFs (default PayrollPro, same as VITE_COMPANY_NAME in the client)
//   APP_URL               where the app is reachable, for links in emails (default: the first CLIENT_URL)
import { currentCompany } from "../config/companyContext.js";

const env = (name, fallback = "") => String(process.env[name] ?? fallback).trim();

// Inside a company (every request, the mail worker) the company's own name; otherwise COMPANY_NAME / the app name.
export const companyName = () => currentCompany()?.name || env("COMPANY_NAME") || env("VITE_COMPANY_NAME") || "PayrollPro";

export const appUrl = () => {
  const explicit = env("APP_URL");
  const first = env("CLIENT_URL", "http://localhost:5173").split(",")[0];
  return (explicit || first).trim().replace(/\/+$/, "");
};

export const dailyLimit = () => {
  const n = Number(env("MAIL_DAILY_LIMIT"));
  return Number.isInteger(n) && n > 0 ? n : 300;
};

export const providerName = () => {
  const p = env("MAIL_PROVIDER").toLowerCase();
  if (p === "brevo" || p === "fake" || p === "off") return p;
  return env("BREVO_API_KEY") ? "brevo" : "off";
};

export const sender = () => ({
  email: env("MAIL_SENDER_EMAIL"),
  name: env("MAIL_SENDER_NAME") || companyName(),
});

export const replyTo = () => env("MAIL_REPLY_TO") || null;
