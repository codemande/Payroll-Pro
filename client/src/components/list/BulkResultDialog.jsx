import { CheckCircle2, AlertTriangle } from "lucide-react";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../ui/dialog";
import "../../styles/lists.css";

// Shown after a bulk action when some rows were skipped: what was done, and why each skipped row was left alone.
export default function BulkResultDialog({ result, onClose, extra }) {
  return (
    <Dialog open={!!result} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{result?.succeeded.length ? "Done, with some rows skipped" : "Nothing was changed"}</DialogTitle>
        </DialogHeader>
        {result && (
          <div className="bulk-result">
            <p className="bulk-result-line">
              <CheckCircle2 size={16} aria-hidden="true" className="bulk-result-ok" />
              <span>{result.message}.</span>
            </p>
            <p className="bulk-result-line">
              <AlertTriangle size={16} aria-hidden="true" className="bulk-result-warn" />
              <span>
                {result.skipped.length} {result.skipped.length === 1 ? "row was" : "rows were"} skipped:
              </span>
            </p>
            <ul className="bulk-result-list">
              {result.skipped.map((s) => (
                <li key={s.id}>
                  <strong>{s.label}</strong>
                  <span>{s.reason}</span>
                </li>
              ))}
            </ul>
            {extra}
            <Button variant="accent" className="btn-block" onClick={onClose}>Close</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
