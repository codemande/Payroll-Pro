import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, Scale } from "lucide-react";
import api from "../../services/api";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { LoadingState } from "../ui/spinner";
import EmptyState from "../EmptyState";
import { balanceText } from "../../lib/leave";

export default function LeaveBalancesTab() {
  const [year, setYear] = useState(String(new Date().getUTCFullYear()));
  const valid = /^\d{4}$/.test(year) && Number(year) >= 2000 && Number(year) <= 2100;

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["leave-balances", year],
    enabled: valid,
    queryFn: async () => (await api.get("/leave/balances", { params: { year } })).data,
  });

  return (
    <div>
      <div className="toolbar">
        <Label htmlFor="bal-year" className="sr-only">Year</Label>
        <Input id="bal-year" type="number" inputMode="numeric" min="2000" max="2100" value={year} onChange={(e) => setYear(e.target.value)} className="leave-year-input" aria-label="Year" />
        <p className="form-hint">Working days used, waiting for approval, and left in the year. Approved and pending requests both count against the allowance.</p>
      </div>

      {!valid ? (
        <EmptyState compact icon={Scale} title="Choose a year" description="Enter a 4-digit year, for example 2026." />
      ) : isLoading ? (
        <LoadingState label="Calculating balances..." />
      ) : isError ? (
        <EmptyState icon={AlertCircle} title="Could not load balances" description="Something went wrong while fetching your data." action={<Button variant="outline" onClick={() => refetch()}>Try again</Button>} />
      ) : data.rows.length === 0 || data.types.length === 0 ? (
        <EmptyState icon={Scale} title="Nothing to show yet" description="Balances appear once you have active employees and at least one active leave type." />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th className="text-left">Employee</th>
                {data.types.map((t) => (
                  <th key={t.id} className="text-left">{t.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.employeeId}>
                  <td className="cell-title">
                    <div>
                      <p className="cell-main">{r.name}</p>
                      <p className="cell-sub">#{r.employeeNumber}</p>
                    </div>
                  </td>
                  {data.types.map((t) => {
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
    </div>
  );
}
