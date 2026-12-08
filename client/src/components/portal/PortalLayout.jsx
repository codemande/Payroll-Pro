import { FileText, CalendarDays, ClipboardCheck, UserRound, LayoutDashboard, Eye } from "lucide-react";
import AppLayout from "../AppLayout";
import { useAuth } from "../../hooks/useAuth";

// Employee portal navigation: only the employee's own pages. No admin links are rendered anywhere in this layout.
const items = [
  { label: "Overview", icon: LayoutDashboard, path: "/portal" },
  { label: "My payslips", icon: FileText, path: "/portal/payslips" },
  { label: "My leave", icon: CalendarDays, path: "/portal/leave" },
  { label: "My attendance", icon: ClipboardCheck, path: "/portal/attendance" },
  { label: "My profile", icon: UserRound, path: "/portal/profile" },
];

export default function PortalLayout({ children }) {
  const { isDemoEmployee } = useAuth();
  const banner = isDemoEmployee ? (
    <div className="demo-banner" role="status">
      <Eye size={16} aria-hidden="true" />
      <span>
        <strong>Demo mode: read-only.</strong> This is what staff see. Browse and download payslips; leave requests and profile changes are disabled.
      </span>
    </div>
  ) : null;
  return (
    <AppLayout navItems={items} home="/portal" menuLabel="Employee portal navigation" tagline="Employee portal" banner={banner}>
      {children}
    </AppLayout>
  );
}
