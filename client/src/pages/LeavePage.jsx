import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { Plus } from "lucide-react";
import api from "../services/api";
import { useAuth } from "../hooks/useAuth";
import { Button } from "../components/ui/button";
import PageHeader from "../components/PageHeader";
import LeaveRequestsTab from "../components/leave/LeaveRequestsTab";
import LeaveBalancesTab from "../components/leave/LeaveBalancesTab";
import LeaveTypesTab from "../components/leave/LeaveTypesTab";
import "../styles/leave.css";

const TABS = [
  { id: "requests", label: "Requests" },
  { id: "balances", label: "Balances" },
  { id: "types", label: "Leave types" },
];

export default function LeavePage() {
  const { isReadOnly } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((t) => t.id === params.get("tab")) ? params.get("tab") : "requests";
  const [addOpen, setAddOpen] = useState(false);

  // Shared by the tabs: employees (active ones can take leave) and leave types
  const { data: employees = [] } = useQuery({ queryKey: ["employees"], queryFn: async () => (await api.get("/employees")).data });
  const { data: types = [] } = useQuery({ queryKey: ["leave-types"], queryFn: async () => (await api.get("/leave/types")).data });

  const initialStatus = ["pending", "approved", "rejected"].includes(params.get("status")) ? params.get("status") : "all";

  return (
    <div>
      <PageHeader title="Leave" subtitle="Leave requests, approvals and yearly balances">
        {!isReadOnly && tab !== "balances" && (
          <Button variant="accent" onClick={() => setAddOpen(true)}>
            <Plus size={16} /> {tab === "types" ? "Add leave type" : "Add leave request"}
          </Button>
        )}
      </PageHeader>

      <div className="tabs" role="tablist" aria-label="Leave sections">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls="leave-panel"
            className="tab"
            onClick={() => setParams(t.id === "requests" ? {} : { tab: t.id }, { replace: true })}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div id="leave-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === "requests" && (
          <LeaveRequestsTab employees={employees} types={types} initialStatus={initialStatus} addOpen={addOpen} setAddOpen={setAddOpen} />
        )}
        {tab === "balances" && <LeaveBalancesTab />}
        {tab === "types" && <LeaveTypesTab addOpen={addOpen} setAddOpen={setAddOpen} />}
      </div>
    </div>
  );
}
