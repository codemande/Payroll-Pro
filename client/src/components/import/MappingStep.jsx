import { AlertTriangle } from "lucide-react";
import { Button } from "../ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../ui/card";
import { Label } from "../ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { DATE_FORMATS, IMPORT_COLUMNS, missingRequired, sampleValues } from "../../lib/employeeImport";

const NONE = "none";

// Step 2: which column of the file is which. Guessed from the column names; every choice can be changed.
export default function MappingStep({ table, mapping, setMapping, sheets, sheetIndex, setSheetIndex, dateFormat, setDateFormat, dateCertain, onBack, onNext }) {
  const missing = missingRequired(mapping);
  const used = new Set(Object.values(mapping).filter((i) => i >= 0));
  const unused = table.headers.filter((_, i) => !used.has(i));

  return (
    <div className="import-stack">
      <Card>
        <CardHeader>
          <CardTitle>Connect your columns</CardTitle>
          <CardDescription>
            We matched what we could by name. Check each line, and pick the right column where it is wrong or missing. {table.rows.length.toLocaleString()} {table.rows.length === 1 ? "row" : "rows"} found.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {sheets.length > 1 && (
            <div className="form-field import-sheet">
              <Label htmlFor="import-sheet">Sheet</Label>
              <Select value={String(sheetIndex)} onValueChange={(v) => setSheetIndex(Number(v))}>
                <SelectTrigger id="import-sheet"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {sheets.map((s, i) => <SelectItem key={i} value={String(i)}>{s.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="import-map">
            {IMPORT_COLUMNS.map((c) => {
              const index = mapping[c.key];
              const samples = sampleValues(table, index);
              const id = `map-${c.key}`;
              return (
                <div className="import-map-row" key={c.key}>
                  <div className="import-map-target">
                    <Label htmlFor={id}>{c.label}{c.required && <span className="import-required" aria-label="required"> *</span>}</Label>
                    {c.hint && <span className="form-hint">{c.hint}</span>}
                  </div>
                  <div className="import-map-source">
                    <Select value={index >= 0 ? String(index) : NONE} onValueChange={(v) => setMapping({ ...mapping, [c.key]: v === NONE ? -1 : Number(v) })}>
                      <SelectTrigger id={id}><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NONE}>{c.required ? "Choose a column…" : "Not in my file"}</SelectItem>
                        {table.headers.map((h, i) => (
                          <SelectItem key={i} value={String(i)}>{h}{used.has(i) && mapping[c.key] !== i ? " (used)" : ""}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <span className="import-samples" title="First values in this column">{samples.length ? samples.join(" · ") : index >= 0 ? "(empty)" : ""}</span>
                  </div>
                </div>
              );
            })}
          </div>

          {mapping.hireDate >= 0 && (
            <div className="form-field import-date-format">
              <Label htmlFor="import-date-format">How are the dates written?</Label>
              <Select value={dateFormat} onValueChange={setDateFormat}>
                <SelectTrigger id="import-date-format"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {DATE_FORMATS.map((f) => <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>)}
                </SelectContent>
              </Select>
              {!dateCertain && <span className="import-warn"><AlertTriangle size={14} aria-hidden="true" /> Some dates could be read two ways (like 03/04/2024). Check this choice. Dates written 2024-03-15 or as real Excel dates are always read correctly.</span>}
            </div>
          )}

          {unused.length > 0 && (
            <p className="form-hint import-note">Columns that will be ignored: {unused.join(", ")}.</p>
          )}
          {missing.length > 0 && (
            <p className="form-error import-error" role="alert"><AlertTriangle size={16} aria-hidden="true" /> Still needed: {missing.join(", ")}.</p>
          )}
        </CardContent>
      </Card>

      <div className="import-actions">
        <Button variant="outline" onClick={onBack}>Back</Button>
        <Button variant="accent" disabled={missing.length > 0} onClick={onNext}>Check the data</Button>
      </div>
    </div>
  );
}
