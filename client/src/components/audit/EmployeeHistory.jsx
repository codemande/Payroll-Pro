import { useQuery } from "@tanstack/react-query";
import { History } from "lucide-react";
import api from "../../services/api";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import EmptyState from "../EmptyState";
import ListToolbar from "../list/ListToolbar";
import ListBody from "../list/ListBody";
import Pagination from "../list/Pagination";
import ActionBadge from "./ActionBadge";
import AuditChanges from "./AuditChanges";
import { useListQuery } from "../../hooks/useListQuery";
import { employeeHistoryList } from "../../lib/listConfigs";
import { formatWhen, roleLabel } from "../../lib/audit";
import "../../styles/audit.css";

// Groups of actions that can concern one employee (the filter on this tab only offers these)
const EMPLOYEE_GROUPS = new Set(["Employees", "Salaries", "Deductions", "Leave", "Attendance", "Portal logins"]);

// The "History" tab on an employee's page: every recorded change about this person, newest first.
export default function EmployeeHistory({ employeeId }) {
  const list = useListQuery({ queryKey: ["employee-history", employeeId], url: `/employees/${employeeId}/history`, config: employeeHistoryList, ns: "hist" });
  const { data: meta } = useQuery({ queryKey: ["audit-meta"], queryFn: async () => (await api.get("/audit-log/meta")).data, staleTime: 5 * 60 * 1000 });
  const actions = meta?.actions ?? [];
  const filterOptions = { action: actions.filter((a) => EMPLOYEE_GROUPS.has(a.group)).map((a) => ({ value: a.value, label: a.label })) };

  return (
    <Card>
      <CardHeader>
        <CardTitle>History</CardTitle>
        <p className="form-hint">Salary changes, edits, leave decisions and other changes about this employee. Entries are permanent.</p>
      </CardHeader>
      <CardContent>
        <ListToolbar list={list} searchLabel="Search history" placeholder="Search this history..." filterOptions={filterOptions} compact />
        <ListBody
          list={list}
          noun="history entries"
          empty={<EmptyState icon={History} title="No changes recorded yet" description="Changes to this employee from now on appear here, with who made them and when." compact />}
        >
          <ol className="audit-timeline">
            {list.items.map((e) => (
              <li key={e.id} className="audit-timeline-item">
                <div className="audit-timeline-head">
                  <ActionBadge action={e.action} actions={actions} />
                  <time dateTime={e.createdAt} className="audit-when">{formatWhen(e.createdAt)}</time>
                </div>
                <p className="audit-summary">{e.summary}</p>
                <p className="audit-who">
                  {e.actorEmail ?? "System"}
                  {e.actorRole ? ` · ${roleLabel(e.actorRole).toLowerCase()}` : ""}
                  {e.metadata?.bulk ? " · bulk action" : ""}
                  {e.metadata?.via ? ` · via ${e.metadata.via}` : ""}
                </p>
                <AuditChanges changes={e.changes} />
              </li>
            ))}
          </ol>
        </ListBody>
        <Pagination list={list} noun="entries" />
      </CardContent>
    </Card>
  );
}
