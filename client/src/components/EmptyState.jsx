import "../styles/system.css";

// Friendly "nothing here yet" block: icon, message and an optional call to action.
// Pass `action` only when the current user is allowed to do it (hide it in read-only demo mode).
export default function EmptyState({ icon: Icon, title, description, action, compact = false }) {
  return (
    <div className={`empty-state${compact ? " empty-state-compact" : ""}`}>
      {Icon && (
        <div className="empty-state-icon">
          <Icon size={compact ? 20 : 26} aria-hidden="true" />
        </div>
      )}
      <h3 className="empty-state-title">{title}</h3>
      {description && <p className="empty-state-text">{description}</p>}
      {action && <div className="empty-state-action">{action}</div>}
    </div>
  );
}
