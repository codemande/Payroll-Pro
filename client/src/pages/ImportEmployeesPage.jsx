import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check } from "lucide-react";
import { toast } from "sonner";
import api from "../services/api";
import { getErrorMessage } from "../lib/errors";
import { downloadCsv } from "../lib/csv";
import { readImportFile } from "../lib/importFile";
import {
  tableFromMatrix, guessMapping, buildRecords, detectDateFormat, checkTable, templateCsv, TEMPLATE_FILE_NAME, problemReportCsv, fullReportCsv,
} from "../lib/employeeImport";
import PageHeader from "../components/PageHeader";
import { Button } from "../components/ui/button";
import UploadStep from "../components/import/UploadStep";
import MappingStep from "../components/import/MappingStep";
import ReviewStep from "../components/import/ReviewStep";
import ResultStep from "../components/import/ResultStep";
import "../styles/import.css";

const STEPS = [["upload", "Upload"], ["map", "Connect columns"], ["review", "Check"], ["done", "Done"]];
const stamp = () => new Date().toISOString().slice(0, 10);

// Import employees from a CSV or Excel file: upload, connect columns, check every row, then save.
// The browser reads and prepares the file; the server re-checks everything and is the only thing that saves.
export default function ImportEmployeesPage() {
  const queryClient = useQueryClient();
  const [step, setStep] = useState("upload");
  const [fileName, setFileName] = useState("");
  const [sheets, setSheets] = useState([]);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [mapping, setMapping] = useState({});
  const [dateFormat, setDateFormat] = useState("ymd");
  const [options, setOptions] = useState({ onExisting: "skip", onError: "skip" });
  const [result, setResult] = useState(null);
  const [reading, setReading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [round, setRound] = useState(0); // a new number forces a fresh check of the rows

  const table = useMemo(() => tableFromMatrix(sheets[sheetIndex]?.matrix), [sheets, sheetIndex]);
  const dateColumn = mapping.hireDate;
  const dateDetect = useMemo(() => detectDateFormat(dateColumn >= 0 ? table.rows.map((r) => r.cells[dateColumn]) : []), [table, dateColumn]);
  const records = useMemo(() => (step === "upload" ? [] : buildRecords(table, mapping, { dateFormat })), [step, table, mapping, dateFormat]);

  const adopt = (nextSheets, index) => {
    const t = tableFromMatrix(nextSheets[index]?.matrix);
    const m = guessMapping(t.headers);
    setMapping(m);
    setDateFormat(detectDateFormat(m.hireDate >= 0 ? t.rows.map((r) => r.cells[m.hireDate]) : []).format);
  };

  const onFile = async (file) => {
    setUploadError("");
    setReading(true);
    try {
      const read = await readImportFile(file);
      // the first sheet that has any rows (workbooks often start with an empty or notes sheet)
      const first = Math.max(0, read.sheets.findIndex((s) => tableFromMatrix(s.matrix).rows.length > 0));
      const problem = checkTable(tableFromMatrix(read.sheets[first].matrix));
      if (problem) throw new Error(problem);
      setFileName(file.name);
      setSheets(read.sheets);
      setSheetIndex(first);
      adopt(read.sheets, first);
      setStep("map");
    } catch (err) {
      setUploadError(err.message);
    } finally {
      setReading(false);
    }
  };

  const changeSheet = (i) => {
    setSheetIndex(i);
    adopt(sheets, i);
  };

  // Mapped values may change between "Check" runs: send what the mapping currently says.
  const preview = useQuery({
    queryKey: ["employee-import-preview", round, options.onExisting],
    enabled: step === "review",
    retry: false,
    gcTime: 0,
    staleTime: Infinity,
    queryFn: async () => (await api.post("/employees/import/preview", { rows: records, options, fileName })).data,
  });

  const run = useMutation({
    mutationFn: async () => (await api.post("/employees/import", { rows: records, options, fileName })).data,
    onSuccess: (data) => {
      setResult(data);
      setStep("done");
      for (const key of ["employees", "payroll", "payroll-overview", "leave-balances", "audit-log", "positions"]) queryClient.invalidateQueries({ queryKey: [key] });
      if (data.stopped) toast.warning("Nothing was imported");
      else toast.success(`Import finished: ${data.created} added, ${data.updated} updated`);
    },
    onError: (err) => toast.error(getErrorMessage(err, "The import failed")),
  });

  const reportSource = result?.rows ?? preview.data?.rows ?? [];
  const download = (full) => {
    if (full) return downloadCsv(`employee-import-report-${stamp()}.csv`, fullReportCsv(result.rows, records));
    const { csv, count } = problemReportCsv(reportSource, records);
    if (count === 0) return toast.info("There are no rows with problems.");
    downloadCsv(`employee-import-problems-${stamp()}.csv`, csv);
  };

  const startAgain = () => {
    setStep("upload");
    setSheets([]);
    setResult(null);
    setFileName("");
    setUploadError("");
    setMapping({});
    setOptions({ onExisting: "skip", onError: "skip" });
  };

  const stepIndex = STEPS.findIndex(([k]) => k === step);

  return (
    <div>
      <PageHeader title="Import employees" subtitle={fileName ? `File: ${fileName}` : "Add or update many employees at once from a CSV or Excel file."}>
        <Button variant="outline" asChild><Link to="/employees"><ArrowLeft size={16} aria-hidden="true" /> Back to employees</Link></Button>
      </PageHeader>

      <ol className="import-steps" aria-label="Import steps">
        {STEPS.map(([key, label], i) => (
          <li key={key} className={i === stepIndex ? "is-current" : i < stepIndex ? "is-done" : ""} aria-current={i === stepIndex ? "step" : undefined}>
            <span className="import-step-dot">{i < stepIndex ? <Check size={12} aria-hidden="true" /> : i + 1}</span>
            <span className="import-step-label">{label}</span>
          </li>
        ))}
      </ol>

      {step === "upload" && <UploadStep onFile={onFile} busy={reading} error={uploadError} onTemplate={() => downloadCsv(TEMPLATE_FILE_NAME, templateCsv())} />}

      {step === "map" && (
        <MappingStep
          table={table} mapping={mapping} setMapping={setMapping} sheets={sheets} sheetIndex={sheetIndex} setSheetIndex={changeSheet}
          dateFormat={dateFormat} setDateFormat={setDateFormat} dateCertain={dateDetect.certain}
          onBack={startAgain}
          onNext={() => {
            const problem = checkTable(table);
            if (problem) return toast.error(problem);
            setRound((n) => n + 1);
            setStep("review");
          }}
        />
      )}

      {step === "review" && (
        <ReviewStep
          preview={preview.data} loading={preview.isFetching} error={preview.error ? getErrorMessage(preview.error, "The file could not be checked") : ""}
          records={records} options={options} setOptions={setOptions}
          onBack={() => setStep("map")} onImport={() => run.mutate()} importing={run.isPending} onReport={() => download(false)}
        />
      )}

      {step === "done" && result && (
        <ResultStep result={result} problemCount={result.rows.filter((r) => r.errors.length > 0 || r.result === "error").length} onReport={() => download(false)} onFullReport={() => download(true)} onAgain={startAgain} />
      )}
    </div>
  );
}
