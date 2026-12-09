import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertCircle, BarChart3, Users, MinusCircle } from "lucide-react";
import api from "../../services/api";
import { useAuth } from "../../hooks/useAuth";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "../ui/card";
import { Button } from "../ui/button";
import { LoadingState } from "../ui/spinner";
import EmptyState from "../EmptyState";
import { money, compactMoney, monthShort, monthLong, topWithOther, hasNoPayroll } from "../../lib/chartFormat";

import "../../styles/charts.css";

const MAX_BARS = 10; // longer lists fold into "Other"

// Axis / grid colours come from the design-system tokens, so both themes work without extra code.
const AXIS_TICK = { fill: "var(--muted-foreground)", fontSize: 12 };
const GRID = "var(--border)";

// One chart card: title, optional legend, the chart, and a plain table of the same numbers.
function ChartCard({ title, description, legend, className = "", children, table }) {
  return (
    <Card className={`chart-card ${className}`}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent>
        {legend && (
          <ul className="chart-legend" aria-label="Legend">
            {legend.map((l) => (
              <li key={l.label}>
                <span className="chart-swatch" style={{ background: l.color }} aria-hidden="true" />
                {l.label}
              </li>
            ))}
          </ul>
        )}
        {children}
        {table && (
          <details className="chart-details">
            <summary>View as table</summary>
            <div className="chart-table-wrap">{table}</div>
          </details>
        )}
      </CardContent>
    </Card>
  );
}

function ChartTooltip({ active, payload, title, rows }) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload;
  return (
    <div className="chart-tooltip">
      <p className="chart-tooltip-title">{title(point)}</p>
      {rows(point).map((r) => (
        <p key={r.label} className="chart-tooltip-row">
          {r.color && <span className="chart-swatch" style={{ background: r.color }} aria-hidden="true" />}
          <span className="chart-tooltip-label">{r.label}</span>
          <span className="chart-tooltip-value">{r.value}</span>
        </p>
      ))}
    </div>
  );
}

// Category label on the left of a horizontal bar chart: cut long names, full name stays in the tooltip.
function CategoryTick({ x, y, payload }) {
  const text = String(payload.value);
  const shown = text.length > 16 ? `${text.slice(0, 15)}…` : text;
  return (
    <text x={x} y={y} dy={4} textAnchor="end" fill="var(--foreground)" fontSize={12}>
      <title>{text}</title>
      {shown}
    </text>
  );
}

const barHeight = (rows) => Math.max(140, rows * 38 + 24);

function MonthlyCostChart({ months }) {
  const data = months.map((m) => ({ ...m, label: monthShort(m.period) }));
  const series = [
    { key: "net", label: "Net pay", color: "var(--chart-net)" },
    { key: "tax", label: "Tax", color: "var(--chart-tax)" },
    { key: "deductions", label: "Deductions", color: "var(--chart-deductions)" },
  ];

  return (
    <ChartCard
      title="Payroll cost per month"
      description="Gross pay for the last 12 months, split into net pay, tax and deductions. Months with a locked payroll run show its saved figures; other months are estimates."
      className="chart-wide"
      legend={series}
      table={
        <table className="chart-table">
          <thead>
            <tr><th>Month</th><th>Gross</th><th>Net pay</th><th>Tax</th><th>Deductions</th><th>Employer share</th><th>Employees</th><th>Source</th></tr>
          </thead>
          <tbody>
            {months.map((m) => (
              <tr key={m.period}>
                <td>{monthLong(m.period)}</td>
                <td>{money(m.gross, 2)}</td>
                <td>{money(m.net, 2)}</td>
                <td>{money(m.tax, 2)}</td>
                <td>{money(m.deductions, 2)}</td>
                <td>{money(m.employer ?? 0, 2)}</td>
                <td>{m.headcount}</td>
                <td>{m.locked ? "Locked run" : "Estimate"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      }
    >
      <div className="chart-box" role="img" aria-label="Stacked bar chart of payroll cost per month. The same numbers are in the table below.">
        <ResponsiveContainer width="100%" height={280}>
          <BarChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke={GRID} />
            <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={{ stroke: GRID }} interval="preserveStartEnd" minTickGap={4} />
            <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} width={52} tickFormatter={(v) => compactMoney(v)} />
            <Tooltip
              cursor={{ fill: "var(--muted)", opacity: 0.6 }}
              content={
                <ChartTooltip
                  title={(p) => monthLong(p.period)}
                  rows={(p) => [
                    ...[...series].reverse().map((s) => ({ label: s.label, value: money(p[s.key], 2), color: s.color })),
                    { label: "Gross total", value: money(p.gross, 2) },
                    { label: "Employees paid", value: p.headcount },
                    { label: "Source", value: p.locked ? "Locked run" : "Estimate" },
                  ]}
                />
              }
            />
            {series.map((s, i) => (
              <Bar
                key={s.key}
                dataKey={s.key}
                stackId="cost"
                fill={s.color}
                stroke="var(--card)"
                strokeWidth={2}
                maxBarSize={36}
                radius={i === series.length - 1 ? [4, 4, 0, 0] : 0}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </ChartCard>
  );
}

// Horizontal bars: one per category, value label at the end of each bar.
function BarsChart({ rows, label, color, format, tooltipRows, ariaLabel }) {
  return (
    <div className="chart-box" role="img" aria-label={ariaLabel}>
      <ResponsiveContainer width="100%" height={barHeight(rows.length)}>
        <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 64, bottom: 0, left: 0 }}>
          <CartesianGrid horizontal={false} stroke={GRID} />
          <XAxis type="number" hide domain={[0, "dataMax"]} />
          <YAxis type="category" dataKey="label" tickLine={false} axisLine={false} width={116} tick={<CategoryTick />} interval={0} />
          <Tooltip
            cursor={{ fill: "var(--muted)", opacity: 0.6 }}
            content={<ChartTooltip title={(p) => p.fullName || p.label} rows={tooltipRows} />}
          />
          <Bar
            dataKey="value"
            name={label}
            fill={color}
            radius={[0, 4, 4, 0]}
            maxBarSize={22}
            isAnimationActive={false}
            label={{ position: "right", fill: "var(--foreground)", fontSize: 12, formatter: format }}
          >
            {rows.map((r) => (
              <Cell key={r.label} fill={color} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function HeadcountChart({ items, isReadOnly }) {
  const rows = topWithOther(
    items.map((p) => ({ label: p.position, fullName: p.position, value: p.count, department: p.department })),
    MAX_BARS,
    { value: (r) => r.value, make: (rest) => ({ label: "Other", fullName: `${rest.length} other positions`, value: rest.reduce((s, r) => s + r.value, 0), department: "" }) }
  );
  const total = items.reduce((s, p) => s + p.count, 0);

  return (
    <ChartCard
      title="Headcount by position"
      description={total ? `${total} active ${total === 1 ? "employee" : "employees"}` : "Active employees"}
      table={
        total > 0 && (
          <table className="chart-table">
            <thead><tr><th>Position</th><th>Department</th><th>Employees</th></tr></thead>
            <tbody>
              {items.map((p) => (
                <tr key={p.position}><td>{p.position}</td><td>{p.department || "-"}</td><td>{p.count}</td></tr>
              ))}
            </tbody>
          </table>
        )
      }
    >
      {total === 0 ? (
        <EmptyState
          compact
          icon={Users}
          title="No active employees yet"
          description={isReadOnly ? "Headcount per position shows up here once employees are added." : "Add employees to see how they spread across positions."}
          action={
            !isReadOnly && (
              <Button asChild variant="accent" size="sm">
                <Link to="/employees">Add employees</Link>
              </Button>
            )
          }
        />
      ) : (
        <BarsChart
          rows={rows}
          label="Employees"
          color="var(--chart-headcount)"
          format={(v) => v}
          ariaLabel="Bar chart of active employees per position. The same numbers are in the table below."
          tooltipRows={(p) => [
            { label: "Employees", value: p.value },
            ...(p.department ? [{ label: "Department", value: p.department }] : []),
          ]}
        />
      )}
    </ChartCard>
  );
}

function DeductionsChart({ breakdown, isReadOnly }) {
  const items = breakdown.items;
  const rows = topWithOther(
    items.map((d) => ({ label: d.name, fullName: d.name, value: d.amount, employees: d.employees })),
    MAX_BARS,
    { value: (r) => r.value, make: (rest) => ({ label: "Other", fullName: `${rest.length} other deduction types`, value: Math.round(rest.reduce((s, r) => s + r.value * 100, 0)) / 100, employees: null }) }
  );

  return (
    <ChartCard
      title="Deductions breakdown"
      description={items.length ? `${money(breakdown.total, 2)} deducted in ${monthLong(breakdown.period)}` : monthLong(breakdown.period)}
      table={
        items.length > 0 && (
          <table className="chart-table">
            <thead><tr><th>Deduction</th><th>Total</th><th>Employees</th></tr></thead>
            <tbody>
              {items.map((d) => (
                <tr key={d.name}><td>{d.name}</td><td>{money(d.amount, 2)}</td><td>{d.employees}</td></tr>
              ))}
            </tbody>
          </table>
        )
      }
    >
      {items.length === 0 ? (
        <EmptyState
          compact
          icon={MinusCircle}
          title="No deductions this month"
          description={isReadOnly ? "Deductions that apply to employees this month are totalled here." : "Assign deductions to employees and this month's totals appear here."}
          action={
            !isReadOnly && (
              <Button asChild variant="outline" size="sm">
                <Link to="/deductions">Manage deductions</Link>
              </Button>
            )
          }
        />
      ) : (
        <BarsChart
          rows={rows}
          label="Total"
          color="var(--chart-deductions)"
          format={(v) => compactMoney(v)}
          ariaLabel="Bar chart of this month's deductions by type. The same numbers are in the table below."
          tooltipRows={(p) => [
            { label: "Total", value: money(p.value, 2) },
            ...(p.employees ? [{ label: "Employees", value: p.employees }] : []),
          ]}
        />
      )}
    </ChartCard>
  );
}

export default function DashboardCharts() {
  const { isReadOnly } = useAuth();

  const overview = useQuery({
    queryKey: ["payroll-overview"],
    queryFn: async () => (await api.get("/payroll/overview")).data,
    retry: 1, // show the error state (with a retry button) quickly instead of after several silent retries
  });

  if (overview.isLoading) {
    return (
      <Card className="section-gap">
        <LoadingState label="Loading charts..." />
      </Card>
    );
  }

  if (overview.isError) {
    return (
      <div className="section-gap">
        <EmptyState
          icon={AlertCircle}
          title="Could not load the charts"
          description="Something went wrong while fetching the payroll figures. Check your connection and try again."
          action={
            <Button variant="outline" loading={overview.isFetching} onClick={() => overview.refetch()}>
              Try again
            </Button>
          }
        />
      </div>
    );
  }

  const { months, headcountByPosition, deductionsBreakdown } = overview.data;

  return (
    <div className="chart-grid section-gap">
      {hasNoPayroll(months) ? (
        <ChartCard title="Payroll cost per month" description="Gross pay for the last 12 months" className="chart-wide">
          <EmptyState
            compact
            icon={BarChart3}
            title="No payroll to chart yet"
            description={isReadOnly ? "Monthly payroll cost appears here once employees have salaries." : "Add employees with salaries and the monthly payroll cost appears here."}
            action={
              !isReadOnly && (
                <Button asChild variant="accent" size="sm">
                  <Link to="/employees">Add employees</Link>
                </Button>
              )
            }
          />
        </ChartCard>
      ) : (
        <MonthlyCostChart months={months} />
      )}
      <HeadcountChart items={headcountByPosition} isReadOnly={isReadOnly} />
      <DeductionsChart breakdown={deductionsBreakdown} isReadOnly={isReadOnly} />
    </div>
  );
}
