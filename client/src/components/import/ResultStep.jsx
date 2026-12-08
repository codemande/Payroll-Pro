import { Link } from "react-router-dom";
import { CheckCircle2, Download, AlertTriangle } from "lucide-react";
import { Button } from "../ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../ui/card";

// Step 4: what happened.
export default function ResultStep({ result, problemCount, onReport, onFullReport, onAgain }) {
  const nothing = result.created + result.updated === 0;
  return (
    <div className="import-stack">
      <Card>
        <CardHeader>
          <CardTitle className="import-result-title">
            {result.stopped || nothing ? <AlertTriangle size={20} aria-hidden="true" className="import-icon-warn" /> : <CheckCircle2 size={20} aria-hidden="true" className="import-icon-ok" />}
            {result.stopped ? "Nothing was imported" : nothing ? "No employees were added or changed" : "Import finished"}
          </CardTitle>
          <CardDescription>{result.message}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="import-tiles" role="group" aria-label="Result of the import">
            <div className="inset-box import-tile"><div className="inset-label">Added</div><div className="inset-value">{result.created}</div></div>
            <div className="inset-box import-tile"><div className="inset-label">Updated</div><div className="inset-value">{result.updated}</div></div>
            <div className="inset-box import-tile"><div className="inset-label">Skipped</div><div className="inset-value">{result.skipped}</div></div>
            <div className={`inset-box import-tile${result.errors ? " import-tile-bad" : ""}`}><div className="inset-label">Not imported</div><div className="inset-value">{result.errors}</div></div>
          </div>
          <div className="import-actions import-actions-start">
            {problemCount > 0 && <Button variant="outline" onClick={onReport}><Download size={16} aria-hidden="true" /> Download the rows with problems</Button>}
            <Button variant="outline" onClick={onFullReport}><Download size={16} aria-hidden="true" /> Download full report</Button>
          </div>
          <p className="form-hint import-note">This import is recorded in the Audit Log (one entry for the file, one for each employee added or changed).</p>
        </CardContent>
      </Card>
      <div className="import-actions">
        <Button variant="outline" onClick={onAgain}>Import another file</Button>
        <Button variant="accent" asChild><Link to="/employees">View employees</Link></Button>
      </div>
    </div>
  );
}
