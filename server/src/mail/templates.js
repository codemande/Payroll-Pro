// The words of every email. Plain text first (always sent), plus a simple HTML version with inline styles.
// Payslip emails contain NO money figures: the amounts are only in the attached PDF and the employee portal.
import { appUrl, companyName } from "./config.js";

const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const shell = ({ company, heading, paragraphs, button, footer }) => `<!doctype html>
<html><body style="margin:0;padding:24px;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:#0d1a33">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:8px;border-top:6px solid #f5a623">
<tr><td style="padding:28px 32px">
<p style="margin:0 0 16px;font-size:13px;font-weight:bold;letter-spacing:.04em;color:#6e6e6e;text-transform:uppercase">${esc(company)}</p>
<h1 style="margin:0 0 16px;font-size:20px">${esc(heading)}</h1>
${paragraphs.map((p) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.5">${esc(p)}</p>`).join("\n")}
${button ? `<p style="margin:22px 0"><a href="${esc(button.url)}" style="background:#0d1a33;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:6px;font-size:14px">${esc(button.label)}</a></p>` : ""}
<p style="margin:24px 0 0;font-size:12px;line-height:1.5;color:#6e6e6e">${esc(footer)}</p>
</td></tr></table></td></tr></table></body></html>`;

export const absoluteLink = (path) => (path ? `${appUrl()}${path.startsWith("/") ? "" : "/"}${path}` : appUrl());

export const payslipEmail = ({ name, monthName, fileName, hasAttachment = true }) => {
  const company = companyName();
  const first = String(name || "").trim().split(/\s+/)[0] || "there";
  const portal = absoluteLink("/portal/payslips");
  const lines = [
    `Hello ${first},`,
    hasAttachment ? `Your payslip for ${monthName} is attached to this email as a PDF (${fileName}).` : `Your payslip for ${monthName} is ready.`,
    "You can also see it at any time in the employee portal, if you have a login.",
  ];
  const footer = `Sent by ${company} payroll. This payslip is confidential. If it is not meant for you, please tell your employer and delete this email.`;
  return {
    subject: `Your payslip for ${monthName}`,
    text: `${lines.join("\n\n")}\n\nEmployee portal: ${portal}\n\n--\n${footer}\n`,
    html: shell({ company, heading: `Your payslip for ${monthName}`, paragraphs: lines, button: { label: "Open the employee portal", url: portal }, footer }),
  };
};

export const notificationEmail = ({ title, body, link }) => {
  const company = companyName();
  const url = absoluteLink(link);
  const footer = `You get this email because email notifications are on for your ${company} login. You can turn them off on the Notifications page in the app.`;
  return {
    subject: title,
    text: `${title}\n\n${body ? `${body}\n\n` : ""}Open it: ${url}\n\n--\n${footer}\n`,
    html: shell({ company, heading: title, paragraphs: body ? [body] : [], button: { label: "Open in the app", url }, footer }),
  };
};

export const testEmail = ({ requestedBy }) => {
  const company = companyName();
  const text = `This is a test email from ${company} payroll.\n\nIf you can read this, email sending works. It was requested by ${requestedBy}.\n`;
  return {
    subject: `Test email from ${company}`,
    text,
    html: shell({ company, heading: "Email sending works", paragraphs: [`This is a test email from ${company} payroll.`, `Requested by ${requestedBy}.`], button: null, footer: "No action needed." }),
  };
};
