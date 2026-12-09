import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertCircle, Eye, Mail, RefreshCw, RotateCw, Send } from "lucide-react";
import api from "../../services/api";
import { Button } from "../ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog";
import { LoadingState } from "../ui/spinner";
import { getErrorMessage } from "../../lib/errors";
import { isSending, sendableCount, stateBadgeClass, stateLabel, summaryText } from "../../lib/notifications";
import "../../styles/notifications.css";

// "Email payslips" panel for a LOCKED payroll run: send, watch the progress, retry failures. The server does the sending in the background;
// this panel only starts it and shows the log (it refreshes every few seconds while anything is still going out).
export default function EmailPayslipsCard({ runId, canSend }) {
  const queryClient = useQueryClient();
  const [resend, setResend] = useState(false);
  const [preview, setPreview] = useState(null); // { loading, job, error }

  const key = ["payroll-run", runId, "email-status"];
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: key,
    queryFn: async () => (await api.get(`/payroll/runs/${runId}/email-status`)).data,
    refetchInterval: (query) => (isSending(query.state.data?.summary) ? 3000 : false),
    retry: false,
  });

  const send = useMutation({
    mutationFn: async (body) => (await api.post(`/payroll/runs/${runId}/email-payslips`, body)).data,
    onSuccess: (res) => {
      toast.success(res.queued ? `Queued ${res.queued} payslip email${res.queued === 1 ? "" : "s"}` : "Nothing to send");
      setResend(false);
      queryClient.invalidateQueries({ queryKey: key });
    },
    onError: (err) => toast.error(getErrorMessage(err, "Could not queue the payslip emails")),
  });

  const retry = useMutation({
    mutationFn: async (jobId) => (await api.post(`/email/jobs/${jobId}/retry`)).data,
    onSuccess: () => {
      toast.success("Queued again");
      queryClient.invalidateQueries({ queryKey: key });
    },
    onError: (err) => toast.error(getErrorMessage(err, "Could not retry")),
  });

  const test = useMutation({
    mutationFn: async () => (await api.post("/email/test")).data,
    onSuccess: (res) => toast.success(res.isFake ? "Demo mode: the test email was recorded, nothing was sent" : `Test email sent to ${res.to}`),
    onError: (err) => toast.error(getErrorMessage(err, "The test email failed")),
  });

  const openPreview = async (jobId) => {
    setPreview({ loading: true });
    try {
      setPreview({ job: (await api.get(`/email/jobs/${jobId}`)).data });
    } catch (err) {
      setPreview({ error: getErrorMessage(err, "Could not load the email") });
    }
  };

  const summary = data?.summary;
  const mail = data?.mail;
  const sending = isSending(summary);
  const todo = sendableCount(summary, resend);
  const unavailable = mail && mail.available === false;
  const notConfigured = mail && !mail.configured;

  return (
    <Card className="email-panel">
      <CardHeader>
        <div className="email-panel-head">
          <div>
            <CardTitle>Email payslips</CardTitle>
            <CardDescription>
              {summary ? summaryText(summary) : "Each employee with an email address gets their payslip as a PDF."}
              {mail && mail.isFake && " Demo mode: emails are recorded here but never sent."}
            </CardDescription>
          </div>
          {canSend && (
            <div className="email-panel-actions">
              {summary && summary.sent > 0 && (
                <label className="email-resend">
                  <input type="checkbox" checked={resend} onChange={(e) => setResend(e.target.checked)} /> Also resend ones already sent
                </label>
              )}
              <Button variant="accent" size="sm" onClick={() => send.mutate({ resend })} loading={send.isPending} disabled={!summary || todo === 0 || notConfigured || unavailable}>
                {!send.isPending && <Send size={14} />} {todo > 0 ? `Email ${todo} payslip${todo === 1 ? "" : "s"}` : "Email payslips"}
              </Button>
              <Button variant="outline" size="sm" onClick={() => test.mutate()} loading={test.isPending} disabled={notConfigured || unavailable}>
                {!test.isPending && <Mail size={14} />} Send me a test
              </Button>
            </div>
          )}
        </div>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <LoadingState label="Loading email status..." />
        ) : isError ? (
          <div role="alert" className="email-notice">
            <AlertCircle size={16} aria-hidden="true" />
            <span>
              {getErrorMessage(error, "Could not load the email status.")}{" "}
              <Button variant="link" size="sm" onClick={() => refetch()}>Try again</Button>
            </span>
          </div>
        ) : (
          <>
            {notConfigured && (
              <div className="email-notice" role="status">
                <AlertCircle size={16} aria-hidden="true" />
                <span>Email is not set up on this server yet. Set BREVO_API_KEY and MAIL_SENDER_EMAIL (a sender verified in Brevo) on the server, then reload. See the README.</span>
              </div>
            )}
            {mail && mail.configured && !mail.isFake && (
              <p className="form-hint">
                Sending through Brevo. {mail.sentToday} of {mail.dailyLimit} emails used today.
              </p>
            )}
            {sending && (
              <p className="form-hint" role="status">
                <RefreshCw size={12} aria-hidden="true" /> Sending in the background. This list refreshes by itself.
              </p>
            )}
            <div className="email-table-wrap">
              <table className="email-table">
                <caption className="sr-only">Payslip email status per employee</caption>
                <thead>
                  <tr>
                    <th scope="col">Employee</th>
                    <th scope="col">Email</th>
                    <th scope="col">Status</th>
                    <th scope="col"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {data.employees.map((e) => (
                    <tr key={e.employeeId}>
                      <td>
                        {e.employeeName}
                        <span className="form-hint pref-hint">{e.employeeNumber}</span>
                      </td>
                      <td>{e.email || <span className="text-muted">None</span>}</td>
                      <td>
                        <span className={`badge ${stateBadgeClass(e.state)}`}>{stateLabel(e.state)}</span>
                        {e.attempts > 1 && <span className="form-hint pref-hint">{e.attempts} attempts</span>}
                        {e.state === "failed" && e.lastError && <span className="email-error">{e.lastError}</span>}
                      </td>
                      <td>
                        {canSend && e.state === "failed" && e.jobId && (
                          <Button variant="ghost" size="sm" onClick={() => retry.mutate(e.jobId)} disabled={retry.isPending}>
                            <RotateCw size={14} /> Retry<span className="sr-only"> {e.employeeName}</span>
                          </Button>
                        )}
                        {mail?.isFake && e.state === "sent" && e.jobId && (
                          <Button variant="ghost" size="sm" onClick={() => openPreview(e.jobId)}>
                            <Eye size={14} /> View<span className="sr-only"> email to {e.employeeName}</span>
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </CardContent>

      <Dialog open={Boolean(preview)} onOpenChange={(o) => !o && setPreview(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Email preview</DialogTitle>
            <DialogDescription>Demo mode records the email instead of sending it.</DialogDescription>
          </DialogHeader>
          {preview?.loading && <LoadingState label="Loading..." />}
          {preview?.error && <p role="alert">{preview.error}</p>}
          {preview?.job && (
            <div>
              <p><strong>To:</strong> {preview.job.toName} ({preview.job.toEmail})</p>
              <p><strong>Subject:</strong> {preview.job.preview?.subject ?? preview.job.subject}</p>
              {preview.job.preview?.attachments?.length > 0 && (
                <p><strong>Attachment:</strong> {preview.job.preview.attachments.map((a) => `${a.name} (${Math.round(a.bytes / 1024) || 1} KB)`).join(", ")}</p>
              )}
              <pre className="email-preview">{preview.job.preview?.text ?? "No preview was kept for this email."}</pre>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </Card>
  );
}
