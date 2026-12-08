import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Download, Info } from "lucide-react";
import { Button } from "../ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../ui/card";
import { LoadingState } from "../ui/spinner";
import { STATUS_LABELS } from "../../lib/employeeImport";

const TONE = { create: "badge-success", update: "badge-accent", skip: "", error: "badge-danger" };
const SHOW_FIRST = 200;

const Radio = ({ name, value, current, onChange, label, hint }) => (
  <label className={`import-radio${current === value ? " is-on" : ""}`}>
    <input type="radio" name={name} value={value} checked={current === value} onChange={() => onChange(value)} />
    <span><strong>{label}</strong><span className="form-hint">{hint}</span></span>
  </label>
);

// Step 3: what would happen to every row. Nothing has been saved yet.
export default function ReviewStep({ preview, loading, error, records, options, setOptions, onBack, onImport, importing, onReport }) {
  const [filter, setFilter] = useState("all");
  const [showAll, setShowAll] = useState(false);
  const byRow = useMemo(() => new Map(records.map((r) => [r.row, r])), [records]);

  const counts = preview?.counts;
  const rows = useMemo(() => {
    const all = preview?.rows ?? [];
    return filter === "all" ? all : filter === "problems" ? all.filter((r) => r.status === "error") : all.filter((r) => r.status === filter);
  }, [preview, filter]);
  const visible = showAll ? rows : rows.slice(0, SHOW_FIRST);

  const actionable = (counts?.create ?? 0) + (counts?.update ?? 0);
  const blockedByStop = options.onError === "stop" && (counts?.error ?? 0) > 0;

  return (
    <div className="import-stack">
      <Card>
        <CardHeader>
          <CardTitle>Choose what to do</CardTitle>
          <CardDescription>You can change these and the list below updates. Nothing is saved until you press Import.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="import-options">
            <fieldset className="import-fieldset">
              <legend>Employees that already exist</legend>
              <Radio name="onExisting" value="skip" current={options.onExisting} onChange={(v) => setOptions({ ...options, onExisting: v })} label="Skip them" hint="Leave existing employees exactly as they are." />
              <Radio name="onExisting" value="update" current={options.onExisting} onChange={(v) => setOptions({ ...options, onExisting: v })} label="Update them" hint="Fill in changes from the file. Empty cells never clear anything. A new salary is added to the salary history." />
              <span className="form-hint">Matched by employee number, or by email when the number is new.</span>
            </fieldset>
            <fieldset className="import-fieldset">
              <legend>Rows with problems</legend>
              <Radio name="onError" value="skip" current={options.onError} onChange={(v) => setOptions({ ...options, onError: v })} label="Skip them" hint="Import the good rows and give me a file of the rest." />
              <Radio name="onError" value="stop" current={options.onError} onChange={(v) => setOptions({ ...options, onError: v })} label="Stop the whole import" hint="Save nothing unless every row is fine." />
            </fieldset>
          </div>
        </CardContent>
      </Card>

      {loading && <LoadingState label="Checking every row…" />}
      {error && <p className="form-error import-error" role="alert"><AlertTriangle size={16} aria-hidden="true" /> {error}</p>}

      {counts && !loading && (
        <>
          <div className="import-tiles" role="group" aria-label="Summary of the file">
            <div className="inset-box import-tile"><div className="inset-label">Will be added</div><div className="inset-value">{counts.create}</div></div>
            <div className="inset-box import-tile"><div className="inset-label">Will be updated</div><div className="inset-value">{counts.update}</div></div>
            <div className="inset-box import-tile"><div className="inset-label">Skipped</div><div className="inset-value">{counts.skip}</div></div>
            <div className={`inset-box import-tile${counts.error ? " import-tile-bad" : ""}`}><div className="inset-label">Problems</div><div className="inset-value">{counts.error}</div></div>
          </div>

          {counts.error > 0 && (
            <div className="import-callout">
              <Info size={16} aria-hidden="true" />
              <span>
                {options.onError === "stop"
                  ? `${counts.error} ${counts.error === 1 ? "row has a problem" : "rows have problems"}, so nothing can be imported yet. Fix the file and upload it again, or choose to skip those rows.`
                  : `${counts.error} ${counts.error === 1 ? "row has a problem and will be skipped" : "rows have problems and will be skipped"}. You can download them with the reasons after the import.`}
              </span>
              <Button variant="outline" size="sm" onClick={onReport}><Download size={14} aria-hidden="true" /> Problems (CSV)</Button>
            </div>
          )}

          <div className="import-filters" role="tablist" aria-label="Show rows">
            {[["all", `All (${counts.total})`], ["create", `Added (${counts.create})`], ["update", `Updated (${counts.update})`], ["skip", `Skipped (${counts.skip})`], ["problems", `Problems (${counts.error})`]].map(([key, label]) => (
              <button key={key} type="button" role="tab" aria-selected={filter === key} className={`import-filter${filter === key ? " is-on" : ""}`} onClick={() => setFilter(key)}>{label}</button>
            ))}
          </div>

          {rows.length === 0 ? (
            <p className="form-hint">No rows in this group.</p>
          ) : (
            <div className="table-wrap">
              <table className="data-table import-review">
                <thead>
                  <tr><th>File row</th><th>Employee</th><th>Result</th><th>Details</th></tr>
                </thead>
                <tbody>
                  {visible.map((r) => {
                    const rec = byRow.get(r.row);
                    return (
                      <tr key={r.row}>
                        <td data-label="File row" className="tabular text-muted">{r.row}</td>
                        <td data-label="Employee" className="cell-title">
                          <span className="cell-main">{r.label}</span>
                          <span className="cell-sub">{rec?.employeeNumber ? `#${rec.employeeNumber}` : "No employee number"}</span>
                        </td>
                        <td data-label="Result"><span className={`badge ${TONE[r.status]}`}>{STATUS_LABELS[r.status]}</span></td>
                        <td data-label="Details" className="import-details">
                          {r.errors.map((e, i) => <span className="import-problem" key={`e${i}`}>{e}</span>)}
                          {r.status === "update" && r.changes.length > 0 && <span className="import-note-line">Changes: {r.changes.join(", ")}{r.existing ? ` (${r.existing})` : ""}</span>}
                          {r.warnings.map((w, i) => <span className="import-note-line" key={`w${i}`}>{w}</span>)}
                          {r.status === "create" && r.warnings.length === 0 && r.errors.length === 0 && <span className="import-ok"><CheckCircle2 size={14} aria-hidden="true" /> Ready</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {!showAll && rows.length > SHOW_FIRST && (
            <Button variant="outline" className="import-more" onClick={() => setShowAll(true)}>Show all {rows.length} rows</Button>
          )}
        </>
      )}

      <div className="import-actions">
        <Button variant="outline" onClick={onBack} disabled={importing}>Back</Button>
        <Button variant="accent" loading={importing} disabled={loading || !counts || actionable === 0 || blockedByStop} onClick={onImport}>
          {actionable === 0 && counts ? "Nothing to import" : `Import ${actionable} ${actionable === 1 ? "employee" : "employees"}`}
        </Button>
      </div>
    </div>
  );
}
