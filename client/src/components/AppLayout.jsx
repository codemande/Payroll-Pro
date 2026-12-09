import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";

import {
  LayoutDashboard,
  Users,
  Briefcase,
  Receipt,
  Landmark,
  CalendarCheck,
  CalendarDays,
  ClipboardCheck,
  ScrollText,
  UserCog,
  UserRound,
  ShieldCheck,
  LogOut,
  ChevronRight,
  Menu,
  X,
  Eye,
  Building2,
} from "lucide-react";

import { Button } from "../components/ui/button";
import ThemeToggle from "./ThemeToggle";
import NotificationBell from "./notifications/NotificationBell";
import { SkipLink, MAIN_ID } from "./PageEffects";
import { roleLabel, visibleNav, isStaff, mustChangeStaffPassword } from "../lib/permissions";
import "../styles/layout.css";
import "../styles/users.css";
import "../styles/companies.css";

const adminNavItems = [
  { label: "Dashboard", icon: LayoutDashboard, path: "/" },
  { label: "Employees", icon: Users, path: "/employees" },
  { label: "Positions", icon: Briefcase, path: "/positions" },
  { label: "Deductions", icon: Receipt, path: "/deductions" },
  { label: "Tax Rules", icon: Landmark, path: "/tax-rules" },
  { label: "Leave", icon: CalendarDays, path: "/leave" },
  { label: "Attendance", icon: ClipboardCheck, path: "/attendance" },
  { label: "Payroll Runs", icon: CalendarCheck, path: "/payroll-runs" },
  { label: "Companies", icon: Building2, path: "/companies" },
  { label: "Audit Log", icon: ScrollText, path: "/audit-log", permission: "viewAuditLog" },
  { label: "Users", icon: UserCog, path: "/users", permission: "manageUsers" },
];

// The shell for signed-in pages. Admins, HR and the demo viewer get the admin menu (entries a role cannot open are left out); the employee portal passes its own
// short menu (see PortalLayout), so an employee never sees admin navigation.
export default function AppLayout({ children, navItems = adminNavItems, home = "/", menuLabel = "Main navigation", tagline, banner }) {
  const { signOut, user, isReadOnly, company, companies, switchCompany } = useAuth();
  const staff = isStaff(user);
  // Someone on a temporary password sees no menu entries at all: only the account page works until it is replaced
  const items = staff ? (mustChangeStaffPassword(user) ? [] : visibleNav(navItems, user)) : navItems;
  const location = useLocation();
  // The bell needs a working login: not while a temporary password is still in use
  const showBell = Boolean(user) && !mustChangeStaffPassword(user) && !user.mustChangePassword;
  const [menuOpen, setMenuOpen] = useState(false);

  // Close the phone menu after navigating
  useEffect(() => {
    setMenuOpen(false); // eslint-disable-line react-hooks/set-state-in-effect
  }, [location.pathname]);

  // Escape closes the menu, and the page behind it must not scroll while it is open
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e) => e.key === "Escape" && setMenuOpen(false);
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [menuOpen]);

  return (
    <div className="layout-container">
      <SkipLink />
      {/* Top bar (phones and tablets) */}
      <header className="mobile-topbar">
        <Button
          variant="ghost"
          size="icon"
          className="mobile-topbar-btn"
          onClick={() => setMenuOpen(true)}
          aria-label="Open menu"
          aria-expanded={menuOpen}
          aria-controls="app-sidebar"
        >
          <Menu size={20} />
        </Button>
        <Link to={home} className="mobile-topbar-brand">
          <img src="/payroll-logo-trimmed.svg" alt="" className="mobile-topbar-logo" width="30" height="36" />
          <span className="font-display">PayrollPro</span>
        </Link>
        <div className="mobile-topbar-end">
          {showBell && <NotificationBell />}
          <ThemeToggle className="mobile-topbar-btn" />
        </div>
      </header>

      {menuOpen && <div className="sidebar-backdrop" onClick={() => setMenuOpen(false)} aria-hidden="true" />}

      {/* Sidebar (fixed on desktop, slide-in drawer on phones) */}
      <aside id="app-sidebar" className={`sidebar${menuOpen ? " open" : ""}`} aria-label={menuLabel}>
        <div className="sidebar-header">
          <img src="/payroll-logo-trimmed.svg" alt="" className="sidebar-logo" width="30" height="36" />
          <span className="sidebar-logo-text font-display">PayrollPro</span>
          <Button
            variant="ghost"
            size="icon"
            className="sidebar-close"
            onClick={() => setMenuOpen(false)}
            aria-label="Close menu"
          >
            <X size={18} />
          </Button>
        </div>

        {tagline && <p className="sidebar-tagline">{tagline}</p>}

        {company && (
          <div className="company-switcher">
            <label className="company-switcher-label" htmlFor="company-switcher">Company</label>
            {companies.length > 1 ? (
              <select id="company-switcher" data-testid="company-switcher" value={company.id} onChange={(e) => switchCompany(e.target.value)} aria-label="Switch company">
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>{c.name} ({c.currency})</option>
                ))}
              </select>
            ) : (
              <div className="company-switcher-static" data-testid="company-name" id="company-switcher" title={company.name}>
                <Building2 size={14} aria-hidden="true" /> <span>{company.name}</span> <span className="company-currency-tag">{company.currency}</span>
              </div>
            )}
          </div>
        )}

        <nav className="sidebar-nav">
          {items.map((item) => {
            const isActive = item.path === home ? location.pathname === home : location.pathname.startsWith(item.path);
            return (
              <Link
                key={item.path}
                to={item.path}
                className={`sidebar-nav-link ${isActive ? "active" : "inactive"}`}
                aria-current={isActive ? "page" : undefined}
              >
                <item.icon className="sidebar-nav-icon" size={18} />
                {item.label}
                {isActive && <ChevronRight className="sidebar-nav-chevron" size={16} />}
              </Link>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-user">
            <div>
              <div className="sidebar-user-email" title={user?.email}>
                {user?.email}
              </div>
              {staff && <span className="sidebar-role">{roleLabel(user.role)}</span>}
            </div>
            <div className="sidebar-bell-row">
              {showBell && <NotificationBell />}
              <ThemeToggle className="sidebar-theme-toggle" />
            </div>
          </div>
          {staff && !isReadOnly && (
            <>
              <Link to="/account" className="sidebar-account-link">
                <UserRound size={16} /> My account
              </Link>
              <Link to="/security" className="sidebar-account-link">
                <ShieldCheck size={16} /> Security
              </Link>
            </>
          )}
          <Button variant="ghost" size="sm" onClick={signOut} className="sidebar-logout-btn">
            <LogOut size={16} />
            Sign Out
          </Button>
        </div>
      </aside>

      <main id={MAIN_ID} tabIndex={-1} className="main-content">
        {banner}
        {!banner && isReadOnly && (
          <div className="demo-banner" role="status">
            <Eye size={16} aria-hidden="true" />
            <span>
              <strong>Demo mode: read-only.</strong> Browse everything, download payslips and export CSV. Changes are disabled.
            </span>
          </div>
        )}
        <div className="main-content-inner animate-fade-in" key={`${location.pathname}:${company?.id ?? ""}`}>
          {children}
        </div>
      </main>
    </div>
  );
}
