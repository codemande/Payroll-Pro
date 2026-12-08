import { useRef, useState } from "react";
import { Download, FileSpreadsheet, UploadCloud } from "lucide-react";
import { Button } from "../ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../ui/card";
import { IMPORT_ACCEPT, IMPORT_COLUMNS, IMPORT_MAX_ROWS } from "../../lib/employeeImport";

// Step 1: choose a file (click or drag and drop) or download the template.
export default function UploadStep({ onFile, onTemplate, busy, error }) {
  const input = useRef(null);
  const [over, setOver] = useState(false);

  const pick = (files) => {
    const file = files?.[0];
    if (file) onFile(file);
    if (input.current) input.current.value = ""; // choosing the same file again must still fire
  };

  return (
    <div className="import-stack">
      <Card>
        <CardHeader>
          <CardTitle>Upload your file</CardTitle>
          <CardDescription>A CSV or Excel (.xlsx) file with one employee per row and the column names in the first row. Up to {IMPORT_MAX_ROWS.toLocaleString()} employees per file.</CardDescription>
        </CardHeader>
        <CardContent>
          <div
            className={`import-drop${over ? " is-over" : ""}`}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files); }}
          >
            <UploadCloud size={28} aria-hidden="true" />
            <p className="import-drop-title">Drop a file here</p>
            <p className="form-hint">or</p>
            <Button variant="accent" loading={busy} onClick={() => input.current?.click()}>
              <FileSpreadsheet size={16} aria-hidden="true" /> Choose a file
            </Button>
            <input ref={input} type="file" accept={IMPORT_ACCEPT} className="import-file-input" aria-label="Choose a CSV or Excel file" onChange={(e) => pick(e.target.files)} />
          </div>
          {error && <p className="form-error import-error" role="alert">{error}</p>}
          <p className="form-hint import-note">
            Your file is read in your browser. Only the rows are sent to the server, which checks every one again before anything is saved.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="card-header-row">
          <div>
            <CardTitle>Not sure how the file should look?</CardTitle>
            <CardDescription>Start from the template. Column names in your own file do not have to match: you will connect them in the next step.</CardDescription>
          </div>
          <Button variant="outline" onClick={onTemplate}><Download size={16} aria-hidden="true" /> Download template</Button>
        </CardHeader>
        <CardContent>
          <div className="table-wrap">
            <table className="data-table import-columns">
              <thead>
                <tr><th>Column</th><th>Needed?</th><th>Notes</th></tr>
              </thead>
              <tbody>
                {IMPORT_COLUMNS.map((c) => (
                  <tr key={c.key}>
                    <td data-label="Column" className="cell-title"><span className="cell-main">{c.label}</span></td>
                    <td data-label="Needed?">{c.required ? <span className="badge badge-accent">Required</span> : <span className="text-muted">Optional</span>}</td>
                    <td data-label="Notes" className="text-muted">{c.hint ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="form-hint import-note">
            In Excel, format the Employee number and Phone columns as Text so leading zeros are kept. Dates can be written as 2024-03-15 or as real Excel dates.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
