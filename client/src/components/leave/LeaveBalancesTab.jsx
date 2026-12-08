import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { Scale } from "lucide-react";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import EmptyState from "../EmptyState";
import { balanceText } from "../../lib/leave";
import { leaveBalancesList } from "../../lib/listConfigs";
import { useListQuery } from "../../hooks/useListQuery";
import ListToolbar from "../list/ListToolbar";
import ListBody from "../list/ListBody";
import SortHeader from "../list/SortHeader";
import Pagination from "../list/Pagination";

export default function LeaveBalancesTab() {
  // The year lives in the URL too (?tab=balances&year=2025), next to the list's own search, filter, sort and page
  const [params, setParams] = useSearchParams();
  const year = params.get("year") ?? String(new Date().getUTCFullYear());
  const setYear = (value) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set("year", value);
      next.delete("page");
      return next;
    }, { replace: true });
  const valid = /^\d{4}$/.test(year) && Number(year) >= 2000 && Number(year) <= 2100;

  const extraParams = useMemo(() => ({ year }), [year]);
  const list = useListQuery({ queryKey: ["leave-balances", year], url: "/leave/balances", config: leaveBalancesList, extraParams, enabled: valid });
  const types = list.data?.types ?? [];

  return (
    <div>
      <div className="toolbar">
        <Label htmlFor="bal-year" className="sr-only">Year</Label>
        <Input id="bal-year" type="number" inputMode="numeric" min="2000" max="2100" value={year} onChange={(e) => setYear(e.target.value)} className="leave-year-input" aria-label="Year" />
        <p className="form-hint">Working days used, waiting for approval, and left in the year. Approved and pending requests both count against the allowance.</p>
      </div>

      {!valid ? (
        <EmptyState compact icon={Scale} title="Choose a year" description="Enter a 4-digit year, for example 2026." />
      ) : (
        <>
          <ListToolbar list={list} searchLabel="Search employees" placeholder="Search name or employee number..." sortInHeader />
          <ListBody
            list={list}
            noun="employees"
            loadingLabel="Calculating balances..."
            empty={<EmptyState icon={Scale} title="Nothing to show yet" description="Balances appear once you have active employees and at least one active leave type." />}
          >
            {types.length === 0 ? (
              <EmptyState icon={Scale} title="Nothing to show yet" description="Balances appear once you have at least one active leave type." />
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <SortHeader list={list} sortKey="name">Employee</SortHeader>
                      {types.map((t) => (
                        <th key={t.id} className="text-left">{t.name}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {list.items.map((r) => (
                      <tr key={r.employeeId}>
                        <td className="cell-title">
                          <div>
                            <p className="cell-main">{r.name}</p>
                            <p className="cell-sub">#{r.employeeNumber}</p>
                          </div>
                        </td>
                        {types.map((t) => {
                          const b = r.balances[t.id];
                          const low = b.allowance !== null && b.remaining === 0;
                          return (
                            <td key={t.id} data-label={t.name}>
                              <span className={`tabular${low ? " leave-low" : ""}`}>{balanceText(b)}</span>
                              <span className="cell-sub leave-balance-sub">
                                {b.used} used{b.pending ? `, ${b.pending} pending` : ""}
                              </span>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </ListBody>
          <Pagination list={list} noun="employees" />
        </>
      )}
    </div>
  );
}
