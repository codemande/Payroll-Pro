import test from "node:test";
import assert from "node:assert/strict";
import { badgeText, bellLabel, notificationsPathFor, timeAgo, safeLink, stateLabel, isSending, summaryText, sendableCount } from "./notifications.js";

test("badgeText hides zero and caps at 99+", () => {
  assert.equal(badgeText(0), "");
  assert.equal(badgeText(-3), "");
  assert.equal(badgeText("x"), "");
  assert.equal(badgeText(7), "7");
  assert.equal(badgeText(99), "99");
  assert.equal(badgeText(100), "99+");
});

test("bellLabel names the unread count", () => {
  assert.equal(bellLabel(0), "Notifications, none unread");
  assert.equal(bellLabel(3), "Notifications, 3 unread");
  assert.equal(bellLabel(250), "Notifications, 99+ unread");
});

test("notificationsPathFor sends employees to the portal", () => {
  assert.equal(notificationsPathFor({ role: "employee" }), "/portal/notifications");
  assert.equal(notificationsPathFor({ role: "admin" }), "/notifications");
  assert.equal(notificationsPathFor(null), "/notifications");
});

test("timeAgo", () => {
  const now = Date.parse("2026-12-09T12:00:00Z");
  assert.equal(timeAgo("2026-12-09T11:59:50Z", now), "just now");
  assert.equal(timeAgo("2026-12-09T11:55:00Z", now), "5 min ago");
  assert.equal(timeAgo("2026-12-09T09:00:00Z", now), "3 h ago");
  assert.equal(timeAgo("2026-12-07T12:00:00Z", now), "2 days ago");
  assert.equal(timeAgo("2026-12-08T12:00:00Z", now), "1 day ago");
  assert.equal(timeAgo("nonsense", now), "");
  assert.match(timeAgo("2026-01-01T00:00:00Z", now), /2026/);
});

test("safeLink only allows paths inside the app", () => {
  assert.equal(safeLink("/leave"), "/leave");
  assert.equal(safeLink("//evil.example"), null);
  assert.equal(safeLink("https://evil.example"), null);
  assert.equal(safeLink("javascript:alert(1)"), null);
  assert.equal(safeLink(null), null);
});

test("state labels and summaries", () => {
  assert.equal(stateLabel("no_email"), "No email address");
  assert.equal(stateLabel("weird"), "weird");
  const s = { total: 10, sent: 5, queued: 1, sending: 1, failed: 1, notSent: 0, noEmail: 1, optedOut: 1 };
  assert.equal(isSending(s), true);
  assert.equal(isSending({ ...s, queued: 0, sending: 0 }), false);
  assert.equal(isSending(null), false);
  assert.equal(summaryText(s), "10 payslips: 5 sent, 2 sending, 1 failed, 1 without an email address, 1 opted out.");
  assert.equal(summaryText({ total: 2, sent: 0, queued: 0, sending: 0, failed: 0, notSent: 0, noEmail: 0, optedOut: 0 }), "2 payslips.");
  assert.equal(sendableCount({ ...s, notSent: 3 }), 4);
  assert.equal(sendableCount({ ...s, notSent: 3 }, true), 9);
});
