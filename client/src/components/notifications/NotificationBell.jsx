import { Link } from "react-router-dom";
import { Bell } from "lucide-react";
import { useAuth } from "../../hooks/useAuth";
import { useUnreadCount } from "../../hooks/useNotifications";
import { badgeText, bellLabel, notificationsPathFor } from "../../lib/notifications";
import "../../styles/notifications.css";

// A link with the unread count. It goes to the notifications page (a plain page is easier to use with a keyboard and a screen reader than a popup).
export default function NotificationBell({ className = "" }) {
  const { user } = useAuth();
  const { data } = useUnreadCount(Boolean(user));
  const count = data?.count ?? 0;
  const text = badgeText(count);
  return (
    <Link to={notificationsPathFor(user)} className={`notification-bell ${className}`} aria-label={bellLabel(count)} data-testid="notification-bell">
      <Bell size={18} aria-hidden="true" />
      {text && <span className="notification-bell-badge" aria-hidden="true">{text}</span>}
    </Link>
  );
}
