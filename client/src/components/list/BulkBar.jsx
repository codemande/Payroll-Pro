import { X } from "lucide-react";
import { Button } from "../ui/button";
import "../../styles/lists.css";

// Appears when rows are ticked: "3 selected", "select all 134 matching", and the bulk actions as children.
// Not rendered at all for read-only users (the page passes selection = null for them).
export default function BulkBar({ list, selection, noun = "item", nouns = "items", children }) {
  if (!selection || selection.count === 0) return null;
  const { count, allMatching } = selection;
  const canSelectAll = !allMatching && list.total > count && list.pages > 1;

  return (
    <div className="bulk-bar" role="region" aria-label="Bulk actions">
      <p className="bulk-bar-count" aria-live="polite">
        <strong>{count}</strong> {count === 1 ? noun : nouns} selected{allMatching ? " (all matching)" : ""}
        {canSelectAll && (
          <button type="button" className="bulk-bar-link" onClick={selection.selectAllMatching}>
            Select all {list.total} matching
          </button>
        )}
      </p>
      <div className="bulk-bar-actions">{children}</div>
      <Button type="button" variant="ghost" size="sm" onClick={selection.clear} aria-label="Clear selection">
        <X size={14} /> Clear
      </Button>
    </div>
  );
}
