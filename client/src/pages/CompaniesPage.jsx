import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Building2, Check, Pencil, Plus, Trash2, ArrowRightLeft } from "lucide-react";
import api from "../services/api";
import { useAuth } from "../hooks/useAuth";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "../components/ui/dialog";
import { LoadingState } from "../components/ui/spinner";
import PageHeader from "../components/PageHeader";
import EmptyState from "../components/EmptyState";
import { getErrorMessage } from "../lib/errors";
import { roleLabel } from "../lib/permissions";
import { COMMON_CURRENCIES, currencyDecimals, formatMoney, parseRate } from "../lib/currency";
import { validateCompany, suggestLocale, ratesToPayload } from "../lib/companies";
import "../styles/companies.css";

const emptyForm = { name: "", legalName: "", country: "", address: "", currency: "USD", locale: "en-US" };

// Create / edit a company: name, legal name, country, address, base currency and number format.
function CompanyDialog({ company, onSaved }) {
  const editing = Boolean(company);
  const [form, setForm] = useState(
    company ? { name: company.name, legalName: company.legalName ?? "", country: company.country ?? "", address: company.address ?? "", currency: company.currency, locale: company.locale } : emptyForm
  );
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));

  const save = useMutation({
    mutationFn: async () => {
      const body = {
        name: form.name.trim(),
        legalName: form.legalName.trim() || null,
        country: form.country.trim() || null,
        address: form.address.trim() || null,
        currency: form.currency.trim().toUpperCase(),
        locale: form.locale.trim(),
      };
      return editing ? (await api.put(`/companies/${company.id}`, body)).data : (await api.post("/companies", body)).data;
    },
    onSuccess: (data) => onSaved(data.company, editing),
    onError: (err) => toast.error(getErrorMessage(err, editing ? "Could not save the company" : "Could not create the company")),
  });

  return (
    <>
      <DialogHeader>
        <DialogTitle>{editing ? `Edit ${company.name}` : "New company"}</DialogTitle>
        <DialogDescription>
          {editing
            ? "The currency can only be changed while the company has no payroll runs, because past payslips stay in the currency they were made in."
            : "A separate set of employees, payroll, tax rules and users. You become its administrator."}
        </DialogDescription>
      </DialogHeader>
      <form
        className="form-stack"
        onSubmit={(e) => {
          e.preventDefault();
          const err = validateCompany(form, { creating: !editing });
          if (err) return toast.error(err);
          save.mutate();
        }}
      >
        <div className="form-field">
          <Label htmlFor="company-name">Company name</Label>
          <Input id="company-name" maxLength={100} value={form.name} onChange={(e) => set({ name: e.target.value })} required />
        </div>
        <div className="company-form-grid">
          <div className="form-field">
            <Label htmlFor="company-legal">Legal name (optional)</Label>
            <Input id="company-legal" maxLength={150} value={form.legalName} onChange={(e) => set({ legalName: e.target.value })} />
          </div>
          <div className="form-field">
            <Label htmlFor="company-country">Country (optional)</Label>
            <Input id="company-country" maxLength={100} value={form.country} onChange={(e) => set({ country: e.target.value })} />
          </div>
        </div>
        <div className="form-field">
          <Label htmlFor="company-address">Address (optional)</Label>
          <Input id="company-address" maxLength={300} value={form.address} onChange={(e) => set({ address: e.target.value })} />
        </div>
        <div className="company-form-grid">
          <div className="form-field">
            <Label htmlFor="company-currency">Currency (ISO code)</Label>
            <Input
              id="company-currency"
              list="company-currencies"
              maxLength={3}
              autoComplete="off"
              value={form.currency}
              onChange={(e) => {
                const currency = e.target.value.toUpperCase();
                set({ currency, ...(!editing ? { locale: suggestLocale(currency, form.locale) } : {}) });
              }}
              required
            />
            <datalist id="company-currencies">{COMMON_CURRENCIES.map((c) => <option key={c} value={c} />)}</datalist>
            <p className="form-hint">{/^[A-Za-z]{3}$/.test(form.currency) ? `${currencyDecimals(form.currency.toUpperCase())} decimal places, shown like ${formatMoney(1234.5, { currency: form.currency.toUpperCase(), locale: form.locale })}` : "For example USD, NGN, EUR or JPY"}</p>
          </div>
          <div className="form-field">
            <Label htmlFor="company-locale">Number format</Label>
            <Input id="company-locale" maxLength={35} autoComplete="off" value={form.locale} onChange={(e) => set({ locale: e.target.value })} required />
            <p className="form-hint">For example en-US, en-NG, de-DE, ja-JP</p>
          </div>
        </div>
        <Button type="submit" variant="accent" className="btn-block" loading={save.isPending}>
          {editing ? "Save changes" : "Create company"}
        </Button>
      </form>
    </>
  );
}

// Exchange rates of the active company: typed in by an administrator, saved with every payroll run when it is locked.
function ExchangeRates({ company, canEdit }) {
  const queryClient = useQueryClient();
  const key = ["company-rates", company.id];
  const [draft, setDraft] = useState(null); // null = show the saved list
  const { data, isLoading, isError } = useQuery({ queryKey: key, queryFn: async () => (await api.get(`/companies/${company.id}/exchange-rates`)).data });
  const saved = (data?.rates ?? []).map((r) => ({ currency: r.currency, rate: String(r.rate) }));
  const rows = draft ?? saved;
  const edit = (next) => setDraft(next);

  const save = useMutation({
    mutationFn: async () => (await api.put(`/companies/${company.id}/exchange-rates`, { rates: ratesToPayload(rows) })).data,
    onSuccess: () => {
      toast.success("Exchange rates saved");
      setDraft(null);
      queryClient.invalidateQueries({ queryKey: key });
      queryClient.invalidateQueries({ queryKey: ["companies-overview"] });
    },
    onError: (err) => toast.error(getErrorMessage(err, "Could not save the exchange rates")),
  });

  const problem = (() => {
    const seen = new Set();
    for (const r of rows) {
      const code = r.currency.trim().toUpperCase();
      if (!/^[A-Z]{3}$/.test(code)) return "Every row needs a 3-letter currency code";
      if (code === company.currency) return `${company.currency} is this company's own currency and needs no rate`;
      if (seen.has(code)) return `${code} is listed twice`;
      seen.add(code);
      if (parseRate(r.rate) === null) return `Enter the rate for ${code} as a number above 0, with a dot for decimals`;
    }
    return "";
  })();

  return (
    <Card className="section-gap">
      <CardHeader>
        <CardTitle className="portal-card-title"><ArrowRightLeft size={18} aria-hidden="true" /> Exchange rates for {company.name}</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="form-hint">
          1 {company.currency} = the rate below, in the other currency. You type these in yourself (no live service). Locking a payroll run saves the rates in force on that run, so combined reports for past months never change.
        </p>
        {isLoading ? (
          <LoadingState label="Loading rates..." />
        ) : isError ? (
          <p className="form-error">Could not load the exchange rates.</p>
        ) : (
          <>
            {rows.length === 0 && <p className="company-note">No rates yet. Without a rate this company cannot be added into combined totals in another currency.</p>}
            {rows.length > 0 && (
              <div className="table-wrap">
                <table className="data-table rates-table">
                  <thead>
                    <tr><th>Currency</th><th>1 {company.currency} =</th>{canEdit && <th className="text-center">Remove</th>}</tr>
                  </thead>
                  <tbody>
                    {rows.map((r, i) => (
                      <tr key={i}>
                        <td data-label="Currency">
                          {canEdit ? (
                            <Input aria-label={`Currency of row ${i + 1}`} maxLength={3} value={r.currency} onChange={(e) => edit(rows.map((x, j) => (j === i ? { ...x, currency: e.target.value.toUpperCase() } : x)))} />
                          ) : r.currency}
                        </td>
                        <td data-label="Rate">
                          {canEdit ? (
                            <Input aria-label={`Rate of row ${i + 1}`} inputMode="decimal" value={r.rate} onChange={(e) => edit(rows.map((x, j) => (j === i ? { ...x, rate: e.target.value } : x)))} />
                          ) : r.rate}
                        </td>
                        {canEdit && (
                          <td className="text-center">
                            <Button variant="ghost" size="sm" className="icon-action icon-action-danger" aria-label={`Remove ${r.currency || "row"}`} onClick={() => edit(rows.filter((_, j) => j !== i))}>
                              <Trash2 size={14} />
                            </Button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {canEdit && (
              <div className="row-actions" style={{ marginTop: "0.75rem" }}>
                <Button variant="outline" size="sm" onClick={() => edit([...rows, { currency: "", rate: "" }])}><Plus size={14} /> Add a currency</Button>
                <Button variant="accent" size="sm" disabled={draft === null || Boolean(problem)} loading={save.isPending} onClick={() => save.mutate()}>Save rates</Button>
                {draft !== null && <Button variant="ghost" size="sm" onClick={() => setDraft(null)}>Discard changes</Button>}
              </div>
            )}
            {canEdit && draft !== null && problem && <p className="form-error" role="alert">{problem}</p>}
          </>
        )}
      </CardContent>
    </Card>
  );
}

// One line per company, with each company's payroll for a month converted into ONE reporting currency.
function Overview({ companies }) {
  const defaultCurrency = companies[0]?.currency ?? "USD";
  const [currency, setCurrency] = useState(defaultCurrency);
  const [period, setPeriod] = useState("");
  const options = [...new Set([...companies.map((c) => c.currency), ...COMMON_CURRENCIES])];
  const { data, isLoading, isError } = useQuery({
    queryKey: ["companies-overview", currency, period],
    queryFn: async () => (await api.get("/companies/overview", { params: { currency, ...(period ? { period } : {}) } })).data,
  });

  return (
    <Card className="section-gap">
      <CardHeader>
        <CardTitle className="portal-card-title"><Building2 size={18} aria-hidden="true" /> All companies together</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="overview-controls">
          <div className="form-field">
            <Label htmlFor="overview-currency">Report in</Label>
            <Input id="overview-currency" list="overview-currencies" maxLength={3} value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} />
            <datalist id="overview-currencies">{options.map((c) => <option key={c} value={c} />)}</datalist>
          </div>
          <div className="form-field">
            <Label htmlFor="overview-period">Month</Label>
            <Input id="overview-period" type="month" value={period} onChange={(e) => setPeriod(e.target.value)} />
          </div>
        </div>
        {isLoading ? (
          <LoadingState label="Loading overview..." />
        ) : isError || !data ? (
          <p className="form-hint">Pick a 3-letter currency code to see the combined numbers.</p>
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table" data-testid="overview-table">
                <thead>
                  <tr>
                    <th>Company</th><th className="text-right">Employees</th><th>Run</th><th className="text-right">Net pay (own currency)</th><th className="text-right">Net pay ({data.currency})</th>
                  </tr>
                </thead>
                <tbody>
                  {data.companies.map((c) => (
                    <tr key={c.id}>
                      <td className="cell-title"><p className="cell-main">{c.name}</p><p className="cell-sub">{c.currency}</p></td>
                      <td data-label="Employees" className="text-right tabular">{c.activeEmployees}</td>
                      <td data-label="Run">{c.run ? `${c.run.period} · ${c.run.status}` : <span className="text-muted">No run for {data.period}</span>}</td>
                      <td data-label="Net (own)" className="text-right tabular">{c.run ? formatMoney(c.run.totals.net, { currency: c.currency, locale: c.locale }) : "—"}</td>
                      <td data-label="Net (reporting)" className="text-right tabular">
                        {c.converted ? formatMoney(c.converted.net, { currency: data.currency }) : c.run ? <span className="text-muted" title="No exchange rate for this currency">No rate</span> : "—"}
                        {c.run && c.rateSource === "locked" && <span className="cell-sub" title="Converted with the rates saved when this run was locked"> locked rate</span>}
                      </td>
                    </tr>
                  ))}
                  <tr className="overview-total">
                    <td>Total</td>
                    <td className="text-right tabular">{data.activeEmployees}</td>
                    <td />
                    <td />
                    <td className="text-right tabular" data-testid="overview-total-net">{formatMoney(data.totals.net, { currency: data.currency })}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="company-note">{data.note}{data.missingRates.length > 0 ? " Some companies have no exchange rate into this currency and are left out of the total." : ""}</p>
          </>
        )}
      </CardContent>
    </Card>
  );
}

export default function CompaniesPage() {
  const { companies, company, switchCompany, refreshUser, isReadOnly } = useAuth();
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState(null); // { company } for edit, {} for new
  const canCreate = !isReadOnly && companies.some((c) => c.role === "admin");
  const activeIsAdmin = company?.role === "admin" && !isReadOnly;

  return (
    <div>
      <PageHeader title="Companies" subtitle="Each company has its own people, payroll, tax rules and currency. Switch between them from the menu.">
        {canCreate && (
          <Button variant="accent" onClick={() => setDialog({})}><Plus size={16} /> New company</Button>
        )}
      </PageHeader>

      {companies.length === 0 ? (
        <EmptyState icon={Building2} title="No companies" description="This login does not belong to a company yet." />
      ) : (
        <div className="table-wrap">
          <table className="data-table" data-testid="companies-table">
            <thead>
              <tr><th>Company</th><th>Currency</th><th>Your role</th><th className="text-center">Actions</th></tr>
            </thead>
            <tbody>
              {companies.map((c) => {
                const active = c.id === company?.id;
                return (
                  <tr key={c.id} className={active ? "company-row-active" : undefined}>
                    <td className="cell-title">
                      <div>
                        <p className="cell-main">{c.name}{active && <span className="badge badge-success user-tag">Active</span>}</p>
                        <p className="cell-sub">{[c.legalName, c.country].filter(Boolean).join(" · ") || "No legal name or country"}</p>
                      </div>
                    </td>
                    <td data-label="Currency">{c.currency} <span className="cell-sub">{formatMoney(1234.5, { currency: c.currency, locale: c.locale })}</span></td>
                    <td data-label="Role"><span className="badge badge-accent">{roleLabel(c.role)}</span></td>
                    <td className="text-center cell-actions">
                      <div className="row-actions">
                        {!active && (
                          <Button variant="outline" size="sm" onClick={() => switchCompany(c.id)} aria-label={`Switch to ${c.name}`}><Check size={14} /> Switch to</Button>
                        )}
                        {c.role === "admin" && !isReadOnly && (
                          <Button variant="ghost" size="sm" onClick={() => setDialog({ company: c })} aria-label={`Edit ${c.name}`}><Pencil size={14} /> Edit</Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {company && <ExchangeRates key={company.id} company={company} canEdit={activeIsAdmin} />}
      {companies.length > 1 && <Overview companies={companies} />}

      <Dialog open={Boolean(dialog)} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent>
          {dialog && (
            <CompanyDialog
              company={dialog.company}
              onSaved={async (saved, wasEditing) => {
                setDialog(null);
                queryClient.invalidateQueries({ queryKey: ["companies-overview"] });
                if (wasEditing) {
                  await refreshUser();
                  toast.success(`${saved.name} saved`);
                } else {
                  toast.success(`${saved.name} created. Switching to it now.`);
                  await switchCompany(saved.id);
                }
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
