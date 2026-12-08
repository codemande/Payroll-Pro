import { useState } from "react";
import { toast } from "sonner";
import { Copy, Check } from "lucide-react";
import { Button } from "../ui/button";
import { DialogHeader, DialogTitle, DialogDescription } from "../ui/dialog";
import "../../styles/portal.css";

// Shown once, right after an invite or a password reset. The server never returns the password again,
// and the app never stores or logs it: if it is lost, reset the password.
export default function TempPasswordDialog({ secret, onClose }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(secret.password);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not copy. Select the password and copy it by hand.");
    }
  };
  return (
    <>
      <DialogHeader>
        <DialogTitle>{secret.invited ? "User invited" : "Password reset"}</DialogTitle>
        <DialogDescription>
          No email is sent. Give {secret.name || "them"} the sign-in details below securely (in person or by a private message).
          The password is shown only once and cannot be looked up later; if it is lost, reset it. They must choose their own at first sign-in.
        </DialogDescription>
      </DialogHeader>
      <p className="form-hint">Sign-in email: <strong>{secret.email}</strong></p>
      <div className="portal-secret">
        <code data-testid="temporary-password">{secret.password}</code>
        <Button variant="outline" size="sm" onClick={copy} aria-label="Copy password">
          {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <Button variant="accent" className="btn-block" onClick={onClose}>I have saved it</Button>
    </>
  );
}
