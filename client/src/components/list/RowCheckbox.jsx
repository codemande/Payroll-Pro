import { useEffect, useRef } from "react";
import "../../styles/lists.css";

// Checkbox for one row, or (with `state`) the "this page" box in the table header: "all" | "some" | "none".
export function RowCheckbox({ checked, onChange, label }) {
  return <input type="checkbox" className="list-check" checked={checked} onChange={onChange} aria-label={label} />;
}

export function PageCheckbox({ state, onChange, label = "Select all rows on this page" }) {
  const ref = useRef(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = state === "some";
  }, [state]);
  return <input ref={ref} type="checkbox" className="list-check" checked={state === "all"} onChange={onChange} aria-label={label} />;
}

// "always" is for card grids, which have no table header at any width. Otherwise on phones the table header (with its "this page" box) is hidden, so the same box is offered above the cards.
export function MobileSelectAll({ selection, always = false }) {
  if (!selection) return null;
  return (
    <label className={always ? "list-mobile-select is-always" : "list-mobile-select"}>
      <PageCheckbox state={selection.pageState} onChange={selection.togglePage} />
      <span>Select all on this page</span>
    </label>
  );
}
