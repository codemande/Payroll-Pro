// Email senders. One interface: mailer.send({ to: { email, name }, subject, text, html, attachments: [{ name, content: Buffer }] })
// resolves { messageId } or throws an Error with `retryable` (true = try again later) and a plain-language message.
//
//   brevo  Brevo's transactional email API (free plan: 300 emails a day). Plain fetch, no SDK.
//   fake   Demo / test sender. NOTHING is sent. The email is kept (mailer.outbox, and on the job's `preview`) so the app
//          can show what would have gone out. Used by the demo server, Docker demo mode, the e2e tests and the API tests.
//   off    Not configured: every send fails with EMAIL_NOT_CONFIGURED and the UI says so.
import { providerName, sender, replyTo } from "./config.js";

export const BREVO_URL = "https://api.brevo.com/v3/smtp/email";

export class MailError extends Error {
  constructor(message, { retryable = false, code = "MAIL_FAILED", status = null } = {}) {
    super(message);
    this.name = "MailError";
    this.retryable = retryable;
    this.code = code;
    this.status = status;
  }
}

// Turns a Brevo answer into a message a person can act on. 4xx other than 429 will not get better by retrying.
export const brevoFailure = (status, body) => {
  const detail = typeof body?.message === "string" ? body.message : "";
  if (status === 401) return new MailError("Brevo refused the API key. Check BREVO_API_KEY on the server.", { code: "BREVO_AUTH", status });
  if (status === 403) return new MailError(`Brevo refused the request${detail ? `: ${detail}` : ""}. Is the sender address verified in Brevo, and is the server's IP allowed?`, { code: "BREVO_FORBIDDEN", status });
  if (status === 400) return new MailError(`Brevo rejected the email${detail ? `: ${detail}` : ""}.`, { code: "BREVO_BAD_REQUEST", status });
  if (status === 402) return new MailError("Brevo says the sending limit of the plan is used up. It will be tried again later.", { retryable: true, code: "BREVO_LIMIT", status });
  if (status === 429) return new MailError("Brevo is rate limiting this app. It will be tried again shortly.", { retryable: true, code: "BREVO_RATE", status });
  if (status >= 500) return new MailError(`Brevo had a problem (HTTP ${status}). It will be tried again.`, { retryable: true, code: "BREVO_DOWN", status });
  return new MailError(`Brevo answered HTTP ${status}${detail ? `: ${detail}` : ""}.`, { code: "BREVO_UNKNOWN", status });
};

const brevoMailer = () => ({
  name: "brevo",
  isFake: false,
  async send({ to, subject, text, html, attachments = [] }) {
    const key = String(process.env.BREVO_API_KEY ?? "").trim();
    const from = sender();
    if (!key) throw new MailError("BREVO_API_KEY is not set on the server.", { code: "EMAIL_NOT_CONFIGURED" });
    if (!from.email) throw new MailError("MAIL_SENDER_EMAIL is not set on the server (use a sender verified in Brevo).", { code: "EMAIL_NOT_CONFIGURED" });
    const payload = {
      sender: { name: from.name, email: from.email },
      to: [{ email: to.email, ...(to.name ? { name: to.name } : {}) }],
      subject,
      textContent: text,
      ...(html ? { htmlContent: html } : {}),
      ...(replyTo() ? { replyTo: { email: replyTo() } } : {}),
      ...(attachments.length ? { attachment: attachments.map((a) => ({ name: a.name, content: Buffer.from(a.content).toString("base64") })) } : {}),
    };
    let res;
    try {
      res = await fetch(BREVO_URL, {
        method: "POST",
        headers: { "api-key": key, "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(20_000),
      });
    } catch (error) {
      throw new MailError(`Could not reach Brevo (${error?.name === "TimeoutError" ? "timed out" : error?.message || "network error"}). It will be tried again.`, { retryable: true, code: "BREVO_NETWORK" });
    }
    const body = await res.json().catch(() => null);
    if (!res.ok) throw brevoFailure(res.status, body);
    return { messageId: body?.messageId ?? null };
  },
});

const fakeMailer = () => ({
  name: "fake",
  isFake: true,
  outbox: [], // everything "sent" in this process (newest last); tests read it
  async send(message) {
    const { to, subject, text, attachments = [] } = message;
    // Demo / test hook: an address ending in @fail.example always fails, @flaky.example fails once. Lets tests and the demo show retries.
    if (/@fail\.example$/i.test(to.email)) throw new MailError("The fake sender was told to fail for this address.", { retryable: false, code: "FAKE_FAIL" });
    if (/@flaky\.example$/i.test(to.email) && !this.flaky.has(to.email + subject)) {
      this.flaky.add(to.email + subject);
      throw new MailError("The fake sender failed once on purpose (temporary error).", { retryable: true, code: "FAKE_FLAKY" });
    }
    const messageId = `fake-${this.outbox.length + 1}-${Date.now().toString(36)}`;
    this.outbox.push({ messageId, to, subject, text, attachments: attachments.map((a) => ({ name: a.name, bytes: a.content.length })), at: new Date().toISOString() });
    if (this.outbox.length > 500) this.outbox.shift();
    if (process.env.NODE_ENV !== "test" && process.env.MAIL_FAKE_LOG !== "off") console.log(`[fake mail] to ${to.email}: ${subject}${attachments.length ? ` (+${attachments.length} attachment)` : ""}`);
    return { messageId };
  },
  flaky: new Set(),
});

const offMailer = () => ({
  name: "off",
  isFake: false,
  async send() {
    throw new MailError("Email is not set up on this server. Set BREVO_API_KEY and MAIL_SENDER_EMAIL (see the README).", { code: "EMAIL_NOT_CONFIGURED" });
  },
});

let override = null;
let cached = null;

export const getMailer = () => {
  if (override) return override;
  const name = providerName();
  if (!cached || cached.name !== name) cached = name === "brevo" ? brevoMailer() : name === "fake" ? fakeMailer() : offMailer();
  return cached;
};

// Tests: install a custom sender (or null to go back to the environment's choice).
export const setMailer = (mailer) => {
  override = mailer;
};
export const resetMailer = () => {
  override = null;
  cached = null;
};

// Brevo needs both values; the fake sender needs nothing. Used by the status endpoint.
export const mailConfigured = () => {
  if (override) return true; // a sender installed by a test
  const name = getMailer().name;
  if (name === "fake") return true;
  if (name === "brevo") return Boolean(String(process.env.BREVO_API_KEY ?? "").trim() && sender().email);
  return false;
};
