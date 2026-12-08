import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertCircle, Check, Copy, Download, ShieldCheck, ShieldOff, Smartphone } from "lucide-react";
import * as authService from "../../services/authService";
import { useAuth } from "../../hooks/useAuth";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "../ui/dialog";
import { LoadingState } from "../ui/spinner";
import { getErrorMessage } from "../../lib/errors";
import { validateCode, backupCodesText } from "../../lib/security";
import "../../styles/security.css";

const day = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "");

// The one-time backup codes, shown right after they are made (and never again).
function BackupCodes({ codes, email, onDone, title = "Save your backup codes" }) {
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not copy. Select the codes and copy them by hand.");
    }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([backupCodesText(codes, { email })], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "payroll-pro-backup-codes.txt";
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>
          If you lose your phone, each of these codes lets you sign in once. They are shown only now and cannot be looked up later.
          Store them somewhere safe, like a password manager.
        </DialogDescription>
      </DialogHeader>
      <ul className="backup-codes" data-testid="backup-codes">
        {codes.map((c) => <li key={c}><code>{c}</code></li>)}
      </ul>
      <div className="security-actions">
        <Button variant="outline" size="sm" onClick={copy}>{copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Copied" : "Copy"}</Button>
        <Button variant="outline" size="sm" onClick={download}><Download size={14} /> Download .txt</Button>
      </div>
      <label className="security-check">
        <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> I have saved these codes
      </label>
      <Button variant="accent" className="btn-block" disabled={!saved} onClick={onDone}>Done</Button>
    </>
  );
}

// Setup: password -> QR + code -> backup codes
function SetupDialog({ email, onFinished, onCancel }) {
  const [step, setStep] = useState("password");
  const [password, setPassword] = useState("");
  const [setup, setSetup] = useState(null);
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState(null);

  const start = useMutation({
    mutationFn: () => authService.twoFactorSetup(password),
    onSuccess: (data) => { setSetup(data); setPassword(""); setStep("scan"); },
    onError: (err) => toast.error(getErrorMessage(err, "Could not start the setup")),
  });
  const confirm = useMutation({
    mutationFn: () => authService.twoFactorEnable(code.replace(/\s/g, "")),
    onSuccess: (data) => { setCodes(data.backupCodes); setSetup(null); setStep("codes"); toast.success("Two-factor sign-in is on"); },
    onError: (err) => toast.error(getErrorMessage(err, "Could not confirm the code")),
  });

  if (step === "codes") return <BackupCodes codes={codes} email={email} onDone={onFinished} />;

  if (step === "scan") {
    return (
      <>
        <DialogHeader>
          <DialogTitle>Scan the QR code</DialogTitle>
          <DialogDescription>
            Open an authenticator app (Google Authenticator, Microsoft Authenticator, Authy, 1Password, Bitwarden...), add an account by scanning this code, then type the 6-digit code it shows.
          </DialogDescription>
        </DialogHeader>
        <div className="security-qr">
          <img src={setup.qrDataUrl} alt="QR code for your authenticator app" width="224" height="224" />
        </div>
        <details className="security-manual">
          <summary>Can't scan? Enter the key by hand</summary>
          <code data-testid="manual-key">{setup.secret}</code>
          <p className="form-hint">Choose "time based" if the app asks. Anyone with this key can make your codes, so keep it private.</p>
        </details>
        <form
          className="form-stack"
          onSubmit={(e) => {
            e.preventDefault();
            const problem = validateCode(code, { allowBackup: false });
            if (problem) return toast.error(problem);
            confirm.mutate();
          }}
        >
          <div className="form-field">
            <Label htmlFor="setup-code">6-digit code</Label>
            <Input id="setup-code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} placeholder="123456" className="security-code-input" value={code} onChange={(e) => setCode(e.target.value)} autoFocus />
          </div>
          <Button type="submit" variant="accent" className="btn-block" loading={confirm.isPending}>{confirm.isPending ? "Checking..." : "Turn on two-factor"}</Button>
          <Button type="button" variant="ghost" className="btn-block" onClick={onCancel}>Cancel</Button>
        </form>
      </>
    );
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Set up two-factor sign-in</DialogTitle>
        <DialogDescription>Each time you sign in you will also type a 6-digit code from an app on your phone. Confirm your password to begin.</DialogDescription>
      </DialogHeader>
      <form
        className="form-stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (!password) return toast.error("Enter your current password");
          start.mutate();
        }}
      >
        <div className="form-field">
          <Label htmlFor="setup-password">Current password</Label>
          <Input id="setup-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
        </div>
        <Button type="submit" variant="accent" className="btn-block" loading={start.isPending}>{start.isPending ? "Starting..." : "Continue"}</Button>
      </form>
    </>
  );
}

// Password + a code: needed to turn 2FA off or to make new backup codes
function ConfirmDialog({ mode, email, onDone }) {
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState(null);
  const off = mode === "disable";

  const run = useMutation({
    mutationFn: () => (off ? authService.twoFactorDisable(password, code.trim()) : authService.twoFactorNewBackupCodes(password, code.trim())),
    onSuccess: (data) => {
      if (off) {
        toast.success("Two-factor sign-in is off");
        onDone();
      } else setCodes(data.backupCodes);
    },
    onError: (err) => toast.error(getErrorMessage(err, "That did not work")),
  });

  if (codes) return <BackupCodes codes={codes} email={email} title="Your new backup codes" onDone={onDone} />;

  return (
    <>
      <DialogHeader>
        <DialogTitle>{off ? "Turn off two-factor sign-in?" : "Make new backup codes"}</DialogTitle>
        <DialogDescription>
          {off
            ? "Your account will be protected by your password only. Enter your password and a current code to confirm."
            : "The old backup codes stop working. Enter your password and a current code to confirm."}
        </DialogDescription>
      </DialogHeader>
      <form
        className="form-stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (!password) return toast.error("Enter your current password");
          const problem = validateCode(code);
          if (problem) return toast.error(problem);
          run.mutate();
        }}
      >
        <div className="form-field">
          <Label htmlFor="confirm-password">Current password</Label>
          <Input id="confirm-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
        </div>
        <div className="form-field">
          <Label htmlFor="confirm-code">Code from your app (or a backup code)</Label>
          <Input id="confirm-code" autoComplete="one-time-code" maxLength={16} placeholder="123456" className="security-code-input" value={code} onChange={(e) => setCode(e.target.value)} />
        </div>
        <Button type="submit" variant={off ? "destructive" : "accent"} className="btn-block" loading={run.isPending}>
          {run.isPending ? "Working..." : off ? "Turn off two-factor" : "Make new codes"}
        </Button>
      </form>
    </>
  );
}

export default function TwoFactorCard() {
  const { user, refreshUser } = useAuth();
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState(null); // "setup" | "disable" | "codes"
  const { data, isLoading, isError, error, refetch } = useQuery({ queryKey: ["two-factor"], queryFn: authService.twoFactorStatus, retry: false });

  const close = async () => {
    setDialog(null);
    await queryClient.invalidateQueries({ queryKey: ["two-factor"] });
    await refreshUser();
  };

  return (
    <Card className="section-gap">
      <CardHeader>
        <CardTitle className="portal-card-title"><Smartphone size={18} aria-hidden="true" /> Two-factor sign-in</CardTitle>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <LoadingState label="Loading..." />
        ) : isError ? (
          <div className="form-error" role="alert">
            <AlertCircle size={16} />
            {getErrorMessage(error, "Could not load your two-factor settings")}
            <Button variant="outline" size="sm" onClick={() => refetch()}>Try again</Button>
          </div>
        ) : data.enabled ? (
          <>
            <p className="security-status"><span className="badge badge-success"><ShieldCheck size={12} /> On</span> since {day(data.enabledAt)}</p>
            <p className="form-hint">
              You are asked for a code from your authenticator app each time you sign in. You have <strong>{data.backupCodesLeft}</strong> unused backup code{data.backupCodesLeft === 1 ? "" : "s"}
              {data.backupCodesLeft <= 3 ? " left. Make new ones soon." : "."}
            </p>
            <div className="security-actions">
              <Button variant="outline" onClick={() => setDialog("codes")}>New backup codes</Button>
              <Button variant="outline" className="icon-action-danger" onClick={() => setDialog("disable")}><ShieldOff size={14} /> Turn off</Button>
            </div>
          </>
        ) : (
          <>
            <p className="security-status"><span className="badge">Off</span></p>
            <p className="form-hint">Add a second step to signing in: a 6-digit code from an app on your phone. Even if someone learns your password, they cannot sign in without your phone.</p>
            <div className="security-actions">
              <Button variant="accent" onClick={() => setDialog("setup")}><ShieldCheck size={16} /> Set up two-factor</Button>
            </div>
          </>
        )}
      </CardContent>

      <Dialog open={Boolean(dialog)} onOpenChange={(o) => !o && close()}>
        <DialogContent>
          {dialog === "setup" && <SetupDialog email={user?.email} onFinished={close} onCancel={close} />}
          {dialog && dialog !== "setup" && <ConfirmDialog mode={dialog} email={user?.email} onDone={close} />}
        </DialogContent>
      </Dialog>
    </Card>
  );
}
