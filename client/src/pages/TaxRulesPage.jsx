import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Landmark, Plus, Pencil, Trash2, Info, Wand2, Calculator, Power, X } from "lucide-react";
import { toast } from "sonner";
import api from "../services/api";
import { useAuth } from "../hooks/useAuth";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Textarea } from "../components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../components/ui/dialog";
import { LoadingState } from "../components/ui/spinner";
import EmptyState from "../components/EmptyState";
import PageHeader from "../components/PageHeader";
import ConfirmDialog from "../components/ConfirmDialog";
import { getErrorMessage } from "../lib/errors";
import { money } from "../lib/chartFormat";
import { moneyStep } from "../lib/currency";
import {
  TAX_METHODS,
  blankRuleSet,
  blankContribution,
  ruleSetToForm,
  formToPayload,
  validateRuleSetForm,
  summarizeRuleSet,
  bandsWithStarts,
  deductionLabel,
  taxLabel,
  suggestSalary,
} from "../lib/taxRules";
import "../styles/payroll-runs.css";
import "../styles/tax-rules.css";

const fmt = (v) => money(v, 0);
const dateText = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/* ---------------- editor ---------------- */

function RuleSetDialog({ open, onOpenChange, editing }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState(() => (editing ? ruleSetToForm(editing) : blankRuleSet()));
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const setBand = (i, patch) => set({ brackets: form.brackets.map((b, j) => (j === i ? { ...b, ...patch } : b)) });
  const setContrib = (i, patch) => set({ contributions: form.contributions.map((c, j) => (j === i ? { ...c, ...patch } : c)) });

  const save = useMutation({
    mutationFn: async () => {
      const body = formToPayload(form);
      return editing ? (await api.put(`/tax-rules/${editing.id}`, body)).data : (await api.post("/tax-rules", body)).data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["tax-rules"] });
      queryClient.invalidateQueries({ queryKey: ["payroll-summary"] });
      toast.success(editing ? "Rule set updated" : "Rule set added");
      onOpenChange(false);
    },
    onError: (err) => toast.error(getErrorMessage(err, "Could not save the rule set")),
  });

  const submit = (e) => {
    e.preventDefault();
    const problem = validateRuleSetForm(form);
    if (problem) return toast.error(problem);
    save.mutate();
  };

  const starts = bandsWithStarts(form.brackets);
  const usesAllowance = form.taxMethod === "flat" || form.taxMethod === "progressive";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="tax-dialog">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit rule set" : "Add rule set"}</DialogTitle>
        </DialogHeader>

        <form onSubmit={submit} className="form-stack" noValidate>
          <div className="form-grid">
            <div className="form-field col-span-2">
              <Label htmlFor="tr-name">Name</Label>
              <Input id="tr-name" value={form.name} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Standard rules 2027" maxLength={100} />
            </div>
            <div className="form-field">
              <Label htmlFor="tr-date">Effective from</Label>
              <Input id="tr-date" type="date" value={form.effectiveFrom} onChange={(e) => set({ effectiveFrom: e.target.value })} />
              <p className="form-hint">Used for every month that starts on or after this date, until a newer set takes over.</p>
            </div>
            <div className="form-field">
              <Label htmlFor="tr-active">Status</Label>
              <label className="checkbox-row" htmlFor="tr-active">
                <input id="tr-active" type="checkbox" checked={form.isActive} onChange={(e) => set({ isActive: e.target.checked })} />
                <span>Active (used for payroll)</span>
              </label>
            </div>
            <div className="form-field col-span-2">
              <Label htmlFor="tr-desc">Notes (optional)</Label>
              <Textarea id="tr-desc" value={form.description} onChange={(e) => set({ description: e.target.value })} rows={2} maxLength={500} placeholder="Where these rates come from, who approved them..." />
            </div>
          </div>

          <div className="rule-section">
            <p className="rule-section-title">Income tax</p>
            <div className="form-field">
              <Label htmlFor="tr-method">How is income tax worked out?</Label>
              <Select value={form.taxMethod} onValueChange={(v) => set({ taxMethod: v })}>
                <SelectTrigger id="tr-method"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TAX_METHODS.map((m) => (
                    <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="form-hint">{TAX_METHODS.find((m) => m.value === form.taxMethod)?.hint}</p>
            </div>

            {form.taxMethod === "flat" && (
              <div className="form-field">
                <Label htmlFor="tr-flat">Flat rate (%)</Label>
                <Input id="tr-flat" type="number" step="0.01" min="0" max="100" value={form.flatRate} onChange={(e) => set({ flatRate: e.target.value })} />
              </div>
            )}

            {usesAllowance && (
              <div className="form-field">
                <Label htmlFor="tr-allowance">Tax-free allowance per year (optional)</Label>
                <Input id="tr-allowance" type="number" step={moneyStep()} min="0" value={form.annualAllowance} onChange={(e) => set({ annualAllowance: e.target.value })} placeholder="0" />
                <p className="form-hint">Taken off yearly taxable income before tax is worked out.</p>
              </div>
            )}

            {form.taxMethod === "progressive" && (
              <div className="form-stack">
                <p className="form-hint">Bands apply to yearly taxable income. Each slice of income is taxed at the rate of the band it falls in. The last band has no upper limit.</p>
                {form.brackets.map((b, i) => {
                  const last = i === form.brackets.length - 1;
                  return (
                    <div key={i} className="rule-row rule-row-band">
                      <div>
                        <Label>From</Label>
                        <p className="band-from tabular">{fmt(starts[i].from ?? 0)}</p>
                      </div>
                      <div className="form-field">
                        <Label htmlFor={`tr-band-to-${i}`}>Up to</Label>
                        {last ? (
                          <p className="band-from">and above</p>
                        ) : (
                          <Input id={`tr-band-to-${i}`} type="number" step={moneyStep()} min="0" value={b.to} onChange={(e) => setBand(i, { to: e.target.value })} />
                        )}
                      </div>
                      <div className="form-field">
                        <Label htmlFor={`tr-band-rate-${i}`}>Rate (%)</Label>
                        <Input id={`tr-band-rate-${i}`} type="number" step="0.01" min="0" max="100" value={b.rate} onChange={(e) => setBand(i, { rate: e.target.value })} />
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="icon-action icon-action-danger"
                        aria-label={`Remove band ${i + 1}`}
                        disabled={form.brackets.length <= 1}
                        onClick={() => set({ brackets: form.brackets.filter((_, j) => j !== i) })}
                      >
                        <X size={16} />
                      </Button>
                    </div>
                  );
                })}
                <Button type="button" variant="outline" size="sm" className="rule-add" disabled={form.brackets.length >= 20} onClick={() => set({ brackets: [...form.brackets, { to: "", rate: "" }] })}>
                  <Plus size={14} /> Add band
                </Button>
              </div>
            )}
          </div>

          <div className="rule-section">
            <p className="rule-section-title">Statutory deductions</p>
            <p className="form-hint">Pension, social security and similar. The employee share is taken from pay. The employer share is an extra cost for the business and is not taken from pay.</p>
            {form.contributions.map((c, i) => (
              <div key={i} className="rule-row rule-row-contrib">
                <div className="form-field">
                  <Label htmlFor={`tr-c-name-${i}`}>Name</Label>
                  <Input id={`tr-c-name-${i}`} value={c.name} onChange={(e) => setContrib(i, { name: e.target.value })} placeholder="e.g. Pension" maxLength={100} />
                </div>
                <div className="form-field">
                  <Label htmlFor={`tr-c-type-${i}`}>Type</Label>
                  <Select value={c.type} onValueChange={(v) => setContrib(i, { type: v, baseCap: v === "fixed" ? "" : c.baseCap })}>
                    <SelectTrigger id={`tr-c-type-${i}`}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="percentage">Percentage of pay</SelectItem>
                      <SelectItem value="fixed">Fixed monthly amount</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="form-field">
                  <Label htmlFor={`tr-c-emp-${i}`}>Employee share {c.type === "percentage" ? "(%)" : ""}</Label>
                  <Input id={`tr-c-emp-${i}`} type="number" step="0.01" min="0" max={c.type === "percentage" ? 100 : undefined} value={c.employeeValue} onChange={(e) => setContrib(i, { employeeValue: e.target.value })} placeholder="0" />
                </div>
                <div className="form-field">
                  <Label htmlFor={`tr-c-er-${i}`}>Employer share {c.type === "percentage" ? "(%)" : ""}</Label>
                  <Input id={`tr-c-er-${i}`} type="number" step="0.01" min="0" max={c.type === "percentage" ? 100 : undefined} value={c.employerValue} onChange={(e) => setContrib(i, { employerValue: e.target.value })} placeholder="0" />
                </div>
                <Button type="button" variant="ghost" size="sm" className="icon-action icon-action-danger" aria-label={`Remove ${c.name || `deduction ${i + 1}`}`} onClick={() => set({ contributions: form.contributions.filter((_, j) => j !== i) })}>
                  <X size={16} />
                </Button>
                {c.type === "percentage" && (
                  <div className="form-field span-all">
                    <Label htmlFor={`tr-c-cap-${i}`}>Monthly cap on pay counted (optional)</Label>
                    <Input id={`tr-c-cap-${i}`} type="number" step={moneyStep()} min="0" value={c.baseCap} onChange={(e) => setContrib(i, { baseCap: e.target.value })} placeholder="No cap" />
                  </div>
                )}
                <label className="checkbox-row span-all">
                  <input type="checkbox" checked={c.reducesTaxableIncome} onChange={(e) => setContrib(i, { reducesTaxableIncome: e.target.checked })} />
                  <span>The employee share reduces taxable income</span>
                </label>
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" className="rule-add" disabled={form.contributions.length >= 20} onClick={() => set({ contributions: [...form.contributions, blankContribution()] })}>
              <Plus size={14} /> Add statutory deduction
            </Button>
          </div>

          <div className="rule-actions">
            <Button type="submit" variant="accent" loading={save.isPending}>{editing ? "Save changes" : "Add rule set"}</Button>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={save.isPending}>Cancel</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- examples ---------------- */

function PresetsDialog({ open, onOpenChange }) {
  const queryClient = useQueryClient();
  const { data: presets, isLoading } = useQuery({
    queryKey: ["tax-presets"],
    queryFn: async () => (await api.get("/tax-rules/presets")).data,
    enabled: open,
  });
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));

  const load = useMutation({
    mutationFn: async (key) => (await api.post("/tax-rules/from-preset", { key, effectiveFrom: date })).data,
    onSuccess: (rs) => {
      queryClient.invalidateQueries({ queryKey: ["tax-rules"] });
      toast.success(`"${rs.name}" added, switched off. Edit it, then turn it on when it is right.`);
      onOpenChange(false);
    },
    onError: (err) => toast.error(getErrorMessage(err, "Could not load the example")),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="tax-dialog">
        <DialogHeader>
          <DialogTitle>Start from an example</DialogTitle>
        </DialogHeader>
        <div className="run-banner run-banner-draft" role="note">
          <Info size={16} aria-hidden="true" />
          <span>These are simplified <strong>examples</strong> to show how rules fit together. They are not legal or tax advice, and rates change. Check them against your local rules, then edit them.</span>
        </div>
        <div className="form-field">
          <Label htmlFor="preset-date">Effective from</Label>
          <Input id="preset-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        {isLoading ? (
          <LoadingState label="Loading examples..." />
        ) : (
          <div className="preset-list">
            {(presets || []).map((p) => (
              <div key={p.key} className="preset-item">
                <div>
                  <p className="cell-main">{p.label}</p>
                  <p className="cell-sub">{p.summary}</p>
                </div>
                <Button variant="outline" size="sm" onClick={() => load.mutate(p.key)} loading={load.isPending && load.variables === p.key} disabled={load.isPending || !date}>
                  Add as rule set
                </Button>
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- try a salary ---------------- */

function Line({ label, value, negative, bold }) {
  return (
    <div className={`detail-row${bold ? " detail-row-total" : ""}`}>
      <span className="detail-row-label">{label}</span>
      <span className={`detail-row-value${negative ? " negative" : ""}`}>{negative ? "-" : ""}{money(value, 2)}</span>
    </div>
  );
}

function TrySalary({ ruleSets, defaultId, monthsPerYear }) {
  const [id, setId] = useState(defaultId || ruleSets[0]?.id);
  const chosen = ruleSets.find((r) => r.id === id) || ruleSets[0];
  const [salary, setSalary] = useState(() => String(suggestSalary(chosen, monthsPerYear)));

  const calc = useMutation({
    mutationFn: async () => (await api.post("/tax-rules/preview", { id: chosen.id, monthlySalary: Number(salary), taxRate: 0 })).data,
    onError: (err) => toast.error(getErrorMessage(err, "Could not calculate")),
  });
  const r = calc.data;

  return (
    <Card className="section-gap">
      <CardHeader>
        <CardTitle>Try a salary</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="try-grid">
          <form
            className="form-stack"
            onSubmit={(e) => {
              e.preventDefault();
              if (!(Number(salary) >= 0) || salary === "") return toast.error("Enter a monthly salary");
              calc.mutate();
            }}
          >
            <div className="form-field">
              <Label htmlFor="try-set">Rule set</Label>
              <Select value={chosen?.id} onValueChange={(v) => { setId(v); setSalary(String(suggestSalary(ruleSets.find((r) => r.id === v), monthsPerYear))); calc.reset(); }}>
                <SelectTrigger id="try-set"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {ruleSets.map((rs) => (
                    <SelectItem key={rs.id} value={rs.id}>{rs.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="form-field">
              <Label htmlFor="try-salary">Monthly salary</Label>
              <Input id="try-salary" type="number" step="0.01" min="0" value={salary} onChange={(e) => setSalary(e.target.value)} />
            </div>
            <Button type="submit" variant="outline" loading={calc.isPending}>{!calc.isPending && <Calculator size={14} />} Calculate</Button>
            <p className="form-hint">Nothing is saved. This shows what one monthly payslip would look like under the chosen rules.</p>
          </form>

          {r && (
            <div className="try-result" aria-live="polite">
              <p className="try-section-label">Pay</p>
              <div className="detail-list">
                <Line label="Gross pay" value={r.monthly.gross} />
                <Line label={taxLabel({ taxDetail: r.monthly.taxDetail, tax: r.monthly.tax })} value={r.monthly.tax} negative />
                {r.monthly.deductions.map((d) => (
                  <Line key={d.id} label={deductionLabel(d)} value={d.amount} negative />
                ))}
                <Line label="Net pay" value={r.monthly.net} bold />
              </div>
              {r.monthly.employerContributions.length > 0 && (
                <>
                  <p className="try-section-label">Employer cost on top of pay</p>
                  <div className="detail-list">
                    {r.monthly.employerContributions.map((c) => (
                      <Line key={c.name} label={deductionLabel(c)} value={c.amount} />
                    ))}
                    <Line label="Total cost to the business" value={r.monthly.employerCost} bold />
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

/* ---------------- page ---------------- */

export default function TaxRulesPage() {
  const { can } = useAuth();
  const isReadOnly = !can("editTaxRules"); // viewers and HR can read the rules; only administrators change them
  const queryClient = useQueryClient();
  const [editorKey, setEditorKey] = useState(0);
  const [editor, setEditor] = useState({ open: false, editing: null });
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [deleting, setDeleting] = useState(null);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["tax-rules"],
    queryFn: async () => (await api.get("/tax-rules")).data,
  });
  const ruleSets = data?.ruleSets ?? [];

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["tax-rules"] });
    queryClient.invalidateQueries({ queryKey: ["payroll-summary"] });
  };

  const toggle = useMutation({
    mutationFn: async (rs) => (await api.put(`/tax-rules/${rs.id}`, { isActive: !rs.isActive })).data,
    onSuccess: (rs) => {
      refresh();
      toast.success(rs.isActive ? `"${rs.name}" is on` : `"${rs.name}" is off`);
    },
    onError: (err) => toast.error(getErrorMessage(err, "Could not change the status")),
  });

  const remove = useMutation({
    mutationFn: async (rs) => (await api.delete(`/tax-rules/${rs.id}`)).data,
    onSuccess: () => {
      refresh();
      setDeleting(null);
      toast.success("Rule set deleted");
    },
    onError: (err) => {
      setDeleting(null);
      toast.error(getErrorMessage(err, "Could not delete the rule set"));
    },
  });

  const openEditor = (editing) => {
    setEditorKey((k) => k + 1); // a fresh form every time the dialog opens
    setEditor({ open: true, editing });
  };

  const header = (
    <PageHeader title="Tax Rules" subtitle={`Income tax bands and statutory deductions such as pension and social security${isReadOnly ? ". View only: only administrators can change tax rules" : ""}`}>
      {!isReadOnly && (
        <>
          <Button variant="outline" onClick={() => setPresetsOpen(true)}>
            <Wand2 size={16} /> Start from an example
          </Button>
          <Button variant="accent" onClick={() => openEditor(null)}>
            <Plus size={16} /> Add rule set
          </Button>
        </>
      )}
    </PageHeader>
  );

  if (isLoading) return <div>{header}<LoadingState label="Loading tax rules..." /></div>;
  if (isError) {
    return (
      <div>
        {header}
        <EmptyState icon={Landmark} title="Could not load the tax rules" description="Something went wrong. If you have just updated the app, make sure database migration 007 has been run." action={<Button variant="outline" onClick={() => refetch()}>Try again</Button>} />
      </div>
    );
  }

  return (
    <div>
      {header}

      <div className="run-banner run-banner-draft" role="note">
        <Info size={16} aria-hidden="true" />
        <span>
          Rules are settings you control, and they are not tied to any country. The rule set <strong>in effect</strong> for a month is the active one with the latest effective date on or before it.
          Locked payroll runs keep the rules they were made under, so past payslips never change. Examples are for illustration only and are not tax advice.
        </span>
      </div>

      {ruleSets.length === 0 ? (
        <EmptyState
          icon={Landmark}
          title="No tax rules yet"
          description="Without a rule set, income tax uses each employee's own tax rate and there are no statutory deductions. Add a rule set to set tax bands and deductions for everyone."
          action={
            !isReadOnly && (
              <div className="rule-actions">
                <Button variant="accent" onClick={() => setPresetsOpen(true)}><Wand2 size={16} /> Start from an example</Button>
                <Button variant="outline" onClick={() => openEditor(null)}><Plus size={16} /> Add rule set</Button>
              </div>
            )
          }
        />
      ) : (
        <div className="rule-list">
          {ruleSets.map((rs) => (
            <Card key={rs.id}>
              <CardContent className="rule-card-body">
                <div className="rule-card-top">
                  <div>
                    <div className="rule-card-title">
                      {rs.name}
                      <span className="rule-badges">
                        {rs.inEffect && <span className="badge badge-success">In effect now</span>}
                        {!rs.isActive && <span className="badge badge-danger">Off</span>}
                        {rs.isActive && !rs.inEffect && <span className="badge">On</span>}
                        {rs.isExample && <span className="badge badge-accent">Example</span>}
                      </span>
                    </div>
                    <p className="rule-meta">Effective from {dateText(rs.effectiveFrom)}</p>
                  </div>
                </div>
                {rs.description && <p className="rule-desc">{rs.description}</p>}
                <ul className="rule-summary">
                  {summarizeRuleSet(rs, fmt).map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
                {!isReadOnly && (
                  <div className="rule-actions">
                    <Button variant="outline" size="sm" onClick={() => openEditor(rs)}><Pencil size={14} /> Edit</Button>
                    <Button variant="outline" size="sm" onClick={() => toggle.mutate(rs)} loading={toggle.isPending && toggle.variables?.id === rs.id} disabled={toggle.isPending}>
                      {!(toggle.isPending && toggle.variables?.id === rs.id) && <Power size={14} />} {rs.isActive ? "Turn off" : "Turn on"}
                    </Button>
                    <Button variant="outline" size="sm" className="icon-action-danger" onClick={() => setDeleting(rs)}><Trash2 size={14} /> Delete</Button>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {ruleSets.length > 0 && <TrySalary key={ruleSets.map((r) => r.id).join()} ruleSets={ruleSets} defaultId={data.currentId} monthsPerYear={data.monthsPerYear} />}

      {editor.open && <RuleSetDialog key={editorKey} open onOpenChange={(o) => setEditor((e) => ({ ...e, open: o }))} editing={editor.editing} />}
      {presetsOpen && <PresetsDialog open onOpenChange={setPresetsOpen} />}

      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete this rule set?"
        description={`"${deleting?.name}" will be removed. Locked payroll runs keep their own copy of the rules, so past payslips do not change. Months without a locked run will use the next rule set in effect, or each employee's own tax rate if there is none.`}
        pending={remove.isPending}
        onConfirm={() => remove.mutate(deleting)}
      />
    </div>
  );
}
