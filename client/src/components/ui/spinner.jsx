import "../../styles/system.css";

function cn(...classes) {
  return classes.filter(Boolean).join(" ");
}

// Small rotating ring. Use size "sm" inside text, "lg" for page level loading.
export function Spinner({ size, className, label }) {
  return (
    <span
      className={cn("spinner", size && `spinner-${size}`, className)}
      role={label ? "status" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    />
  );
}

// Centered spinner with a short message. Used instead of skeleton screens.
export function LoadingState({ label = "Loading...", page = false }) {
  return (
    <div className={cn("loading-state", page && "loading-state-page")} role="status" aria-live="polite">
      <Spinner size="lg" />
      <span>{label}</span>
    </div>
  );
}
