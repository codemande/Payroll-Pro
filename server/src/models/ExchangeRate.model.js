import { supabase, unwrap, isUuid } from "../config/db.js";

// Exchange rates typed in by an administrator, no live service: "1 <company currency> = rate <currency>".
// Every function takes the company id explicitly (the all-companies overview reads several companies' rates).
const ExchangeRate = {
  // { NGN: 1540, EUR: 0.92 }
  async mapFor(companyId) {
    if (!isUuid(companyId)) return {};
    const rows = unwrap(await supabase.from("company_exchange_rates").select("*").eq("company_id", companyId));
    return Object.fromEntries(rows.map((r) => [r.currency, Number(r.rate)]));
  },

  async listFor(companyId) {
    const rows = unwrap(await supabase.from("company_exchange_rates").select("*").eq("company_id", companyId).order("currency"));
    return rows.map((r) => ({ currency: r.currency, rate: Number(r.rate), updatedAt: r.updated_at, updatedBy: r.updated_by_email ?? null }));
  },

  // Replaces the whole list: rates = [{ currency, rate }]
  async replace(companyId, rates, updatedBy = null) {
    const keep = new Set(rates.map((r) => r.currency));
    const existing = unwrap(await supabase.from("company_exchange_rates").select("*").eq("company_id", companyId));
    const stale = existing.filter((r) => !keep.has(r.currency)).map((r) => r.id);
    if (stale.length) unwrap(await supabase.from("company_exchange_rates").delete().in("id", stale));
    if (rates.length) {
      unwrap(
        await supabase
          .from("company_exchange_rates")
          .upsert(rates.map((r) => ({ company_id: companyId, currency: r.currency, rate: r.rate, updated_by_email: updatedBy })), { onConflict: "company_id,currency" })
          .select()
      );
    }
    return this.listFor(companyId);
  },
};

export default ExchangeRate;
