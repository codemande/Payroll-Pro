import { changeRows } from "../../lib/audit";
import "../../styles/audit.css";

// "Phone: (empty) -> 0801": the before and after values of one entry. Shown inside a <details> so long lists stay tidy.
export default function AuditChanges({ changes, label = "Show changes" }) {
  const rows = changeRows(changes);
  if (rows.length === 0) return null;
  return (
    <details className="audit-details">
      <summary>{label} ({rows.length})</summary>
      <dl className="audit-changes">
        {rows.map((r) => (
          <div key={r.field} className="audit-change">
            <dt>{r.label}</dt>
            <dd>
              {r.kind === "changed" && (
                <>
                  <span className="audit-from">{r.from}</span>
                  <span className="audit-arrow" aria-label="changed to">→</span>
                  <span className="audit-to">{r.to}</span>
                </>
              )}
              {r.kind === "set" && <span className="audit-to">{r.to}</span>}
              {r.kind === "removed" && (
                <>
                  <span className="audit-from">{r.from}</span>
                  <span className="audit-note"> (removed)</span>
                </>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
