import { supabase, rawSupabase, unwrap, isUuid, fetchAll } from "../config/db.js";

export const toJob = (r) =>
  r && {
    id: r.id,
    kind: r.kind,
    status: r.status,
    runId: r.run_id ?? null,
    period: r.period ?? null,
    employeeId: r.employee_id ?? null,
    userId: r.user_id ?? null,
    notificationId: r.notification_id ?? null,
    toEmail: r.to_email ?? null,
    toName: r.to_name ?? null,
    subject: r.subject,
    attempts: r.attempts ?? 0,
    maxAttempts: r.max_attempts ?? 3,
    nextAttemptAt: r.next_attempt_at ?? null,
    lastError: r.last_error ?? null,
    provider: r.provider ?? null,
    providerMessageId: r.provider_message_id ?? null,
    preview: r.preview ?? null,
    batchId: r.batch_id ?? null,
    queuedBy: r.queued_by_email ?? null,
    sentAt: r.sent_at ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };

// What the API shows. `preview` (the fake sender's copy of the email) is left out of lists; the detail view adds it.
export const publicJob = (j, { withPreview = false } = {}) => {
  const { preview, ...rest } = j;
  return withPreview ? { ...rest, preview } : { ...rest, hasPreview: Boolean(preview) };
};

const EmailJob = {
  async createMany(jobs) {
    if (!jobs.length) return [];
    const now = new Date().toISOString();
    const rows = jobs.map((j) => ({
      kind: j.kind, status: "queued", run_id: j.runId ?? null, period: j.period ?? null, employee_id: j.employeeId ?? null, user_id: j.userId ?? null,
      notification_id: j.notificationId ?? null, to_email: j.toEmail ?? null, to_name: j.toName ?? null, subject: j.subject, attempts: 0, max_attempts: j.maxAttempts ?? 3,
      next_attempt_at: now, last_error: null, provider: null, provider_message_id: null, preview: null, batch_id: j.batchId ?? null, queued_by_email: j.queuedBy ?? null, sent_at: null,
    }));
    const out = [];
    for (let i = 0; i < rows.length; i += 200) out.push(...unwrap(await supabase.from("email_jobs").insert(rows.slice(i, i + 200)).select()));
    return out.map(toJob);
  },

  async findById(id) {
    if (!isUuid(id)) return null;
    return toJob(unwrap(await supabase.from("email_jobs").select("*").eq("id", id).maybeSingle()));
  },

  // Every payslip email job of one run, oldest first
  async forRun(runId) {
    if (!isUuid(runId)) return [];
    const rows = await fetchAll(() => supabase.from("email_jobs").select("*").eq("run_id", runId).eq("kind", "payslip").order("created_at").order("id"));
    return rows.map(toJob);
  },

  // Filters: kind, status, runId. Newest first. Returns { items, total }.
  async list({ kind, status, runId, page = 1, pageSize = 25 } = {}) {
    let q = supabase.from("email_jobs").select("*", { count: "exact" });
    if (kind) q = q.eq("kind", kind);
    if (status) q = q.eq("status", status);
    if (runId) q = q.eq("run_id", runId);
    const from = (page - 1) * pageSize;
    const res = await q.order("created_at", { ascending: false }).order("id", { ascending: false }).range(from, from + pageSize - 1);
    if (res.error) throw res.error;
    return { items: res.data.map(toJob), total: res.count ?? res.data.length };
  },

  // Queued jobs whose time has come, oldest first
  async due(limit = 25) {
    const rows = unwrap(
      await supabase.from("email_jobs").select("*").eq("status", "queued").lte("next_attempt_at", new Date().toISOString()).order("created_at").order("id").limit(limit)
    );
    return rows.map(toJob);
  },

  // queued -> sending (counts the attempt). Returns null when somebody else took it first.
  async claim(job) {
    const row = unwrap(
      await supabase.from("email_jobs").update({ status: "sending", attempts: job.attempts + 1 }).eq("id", job.id).eq("status", "queued").select().maybeSingle()
    );
    return toJob(row);
  },

  async markSent(id, { provider, messageId, preview }) {
    return toJob(
      unwrap(
        await supabase.from("email_jobs")
          .update({ status: "sent", sent_at: new Date().toISOString(), last_error: null, provider, provider_message_id: messageId ?? null, preview: preview ?? null })
          .eq("id", id).select().maybeSingle()
      )
    );
  },

  async markFailed(id, message) {
    return toJob(unwrap(await supabase.from("email_jobs").update({ status: "failed", last_error: String(message).slice(0, 500) }).eq("id", id).select().maybeSingle()));
  },

  // Put back in the queue to try again at `at`
  async requeue(id, { at = new Date(), error = null, resetAttempts = false } = {}) {
    const patch = { status: "queued", next_attempt_at: at.toISOString(), last_error: error ? String(error).slice(0, 500) : null };
    if (resetAttempts) patch.attempts = 0;
    return toJob(unwrap(await supabase.from("email_jobs").update(patch).eq("id", id).select().maybeSingle()));
  },

  // failed -> queued (the "Retry" button). Only failed jobs; returns null otherwise.
  async retryFailed(id) {
    return toJob(
      unwrap(await supabase.from("email_jobs").update({ status: "queued", attempts: 0, last_error: null, next_attempt_at: new Date().toISOString() }).eq("id", id).eq("status", "failed").select().maybeSingle())
    );
  },

  // After a crash a job can be stuck in "sending". Put those back (every company: this runs when the server starts).
  async recoverStuck(olderThanMs = 5 * 60 * 1000) {
    const cutoff = new Date(Date.now() - olderThanMs).toISOString();
    const rows = unwrap(await rawSupabase.from("email_jobs").update({ status: "queued", next_attempt_at: new Date().toISOString() }).eq("status", "sending").lte("updated_at", cutoff).select("id"));
    return rows.length;
  },

  // Emails sent since `sinceIso` (the daily limit counts from midnight UTC)
  async sentSince(sinceIso) {
    const res = await supabase.from("email_jobs").select("id", { count: "exact", head: true }).eq("status", "sent").gte("sent_at", sinceIso);
    if (res.error) throw res.error;
    return res.count ?? 0;
  },

  // The mail account's daily limit is shared by all companies, so the worker counts across them.
  async sentSinceAllCompanies(sinceIso) {
    const res = await rawSupabase.from("email_jobs").select("id", { count: "exact", head: true }).eq("status", "sent").gte("sent_at", sinceIso);
    if (res.error) throw res.error;
    return res.count ?? 0;
  },

  async countByStatus() {
    const out = { queued: 0, sending: 0, sent: 0, failed: 0 };
    for (const status of Object.keys(out)) {
      const res = await supabase.from("email_jobs").select("id", { count: "exact", head: true }).eq("status", status);
      if (res.error) throw res.error;
      out[status] = res.count ?? 0;
    }
    return out;
  },
};

export default EmailJob;
