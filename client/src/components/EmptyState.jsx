import "../styles/system.css";

// Friendly "nothing here yet" block: icon, message and an optional call to action.
// Pass `action` only when the current user is allowed to do it (hide it in read-only demo mode).
// `as` is the heading level: h2 by default (the page title is the h1); a page that has nothing else, like "not found", passes "h1".
export default function EmptyState({ icon: Icon, title, description, action, compact = false, as: Heading = "h2" }) {
  return (
    <div className={`empty-state${compact ? " empty-state-compact" : ""}`}>
      {Icon && (
        <div className="empty-state-icon">
          <Icon size={compact ? 20 : 26} aria-hidden="true" />
        </div>
      )}
      <Heading className="empty-state-title">{title}</Heading>
      {description && <p className="empty-state-text">{description}</p>}
      {action && <div className="empty-state-action">{action}</div>}
    </div>
  );
}
