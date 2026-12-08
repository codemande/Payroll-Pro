import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { FileDown, Lock, ScrollText } from "lucide-react";
import api from "../services/api";
import { Button } from "../components/ui/button";
import EmptyState from "../components/EmptyState";
import PageHeader from "../components/PageHeader";
import ListToolbar from "../components/list/ListToolbar";
import ListBody from "../components/list/ListBody";
import SortHeader from "../components/list/SortHeader";
import Pagination from "../components/list/Pagination";
import ActionBadge from "../components/audit/ActionBadge";
import AuditChanges from "../components/audit/AuditChanges";
import { useListQuery } from "../hooks/useListQuery";
import { auditLogList } from "../lib/listConfigs";
import { auditToCsv, entityTypeLabel, filterOptionsFromMeta, formatWhen, roleLabel } from "../lib/audit";
import { downloadCsv } from "../lib/csv";
import { getErrorMessage } from "../lib/errors";
import "../styles/audit.css";

// Admins (and the read-only demo) can read the log. Nobody can change it: there is no edit or delete anywhere.
export default function AuditLogPage() {
  const [exporting, setExporting] = useState(false);
  const list = useListQuery({ queryKey: ["audit-log"], url: "/audit-log", config: auditLogList });
  const { data: meta } = useQuery({ queryKey: ["audit-meta"], queryFn: async () => (await api.get("/audit-log/meta")).data, staleTime: 60 * 1000 });
  const filterOptions = filterOptionsFromMeta(meta);

  // Exports everything that matches the current search and filters (not just this page)
  const exportCsv = async () => {
    setExporting(true);
    try {
      const { data } = await api.get("/audit-log/export", { params: { ...list.filterParams, dir: list.state.dir } });
      if (data.items.length === 0) {
        toast.info("There is nothing to export for these filters.");
        return;
      }
      downloadCsv(`audit-log-${new Date().toISOString().slice(0, 10)}.csv`, auditToCsv(data.items, meta));
      toast.success(
        data.truncated
          ? `Exported the newest ${data.max.toLocaleString()} entries. Narrow the dates to export the rest.`
          : `Exported ${data.items.length} ${data.items.length === 1 ? "entry" : "entries"}`,
      );
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to export the audit log"));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div>
      <PageHeader title="Audit Log" subtitle="Who changed what, and when. Entries are permanent: nobody can edit or delete them." />

      <ListToolbar list={list} searchLabel="Search the audit log" placeholder="Search by person, record or text..." filterOptions={filterOptions} sortInHeader>
        <Button variant="outline" onClick={exportCsv} loading={exporting} disabled={list.total === 0}>
          {!exporting && <FileDown size={16} />} {exporting ? "Exporting..." : "Export CSV"}
        </Button>
      </ListToolbar>

      <ListBody
        list={list}
        noun="audit entries"
        empty={
          <EmptyState
            icon={ScrollText}
            title="Nothing recorded yet"
            description="Every change from now on is listed here: edits, salary changes, leave decisions, payroll runs and sign-ins."
          />
        }
      >
        <div className="table-wrap">
          <table className="data-table audit-table">
            <thead>
              <tr>
                <SortHeader list={list} sortKey="time">When</SortHeader>
                <th className="text-left">Person</th>
                <th className="text-left">What happened</th>
                <th className="text-left">Record</th>
              </tr>
            </thead>
            <tbody>
              {list.items.map((e) => (
                <tr key={e.id}>
                  <td data-label="When" className="audit-when-cell">
                    <time dateTime={e.createdAt}>{formatWhen(e.createdAt)}</time>
                  </td>
                  <td data-label="Person">
                    <div>
                      <p className="cell-main audit-email">{e.actorEmail ?? "System"}</p>
                      {e.actorRole && <p className="cell-sub">{roleLabel(e.actorRole)}</p>}
                    </div>
                  </td>
                  <td data-label="What happened" className="audit-what">
                    <div>
                      <ActionBadge action={e.action} actions={meta?.actions} />
                      <p className="audit-summary">{e.summary}</p>
                      {(e.metadata?.bulk || e.metadata?.via || e.metadata?.note) && (
                        <p className="cell-sub">
                          {[e.metadata.bulk && "Part of a bulk action", e.metadata.via && `Via ${e.metadata.via}`, e.metadata.note && `Note: ${e.metadata.note}`].filter(Boolean).join(" · ")}
                        </p>
                      )}
                      <AuditChanges changes={e.changes} />
                    </div>
                  </td>
                  <td data-label="Record">
                    <div>
                      <p className="cell-main">{entityTypeLabel(e.entityType, meta?.entityTypes)}</p>
                      {e.entityLabel && <p className="cell-sub">{e.employeeId ? <Link to={`/employees/${e.employeeId}?tab=history`} className="audit-link">{e.entityLabel}</Link> : e.entityLabel}</p>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ListBody>

      <Pagination list={list} noun="entries" />

      <p className="form-hint audit-footnote">
        <Lock size={13} aria-hidden="true" /> Append-only: the database itself refuses to change or remove entries. Passwords and other secrets are never stored here.
        Times are shown in your time zone; the exported CSV uses UTC.
      </p>
    </div>
  );
}
