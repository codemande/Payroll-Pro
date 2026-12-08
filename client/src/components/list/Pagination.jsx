import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "../ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { Spinner } from "../ui/spinner";
import { PAGE_SIZES, pageWindow, rangeText } from "../../lib/listState";
import "../../styles/lists.css";

// "Showing 21-40 of 134", page buttons and a rows-per-page select. Hidden while there is nothing to page.
export default function Pagination({ list, noun = "results" }) {
  const { total, page, pages, pageSize } = list;
  if (total === 0) return null;

  return (
    <nav className="pagination" aria-label="Pagination">
      <p className="pagination-summary" aria-live="polite">
        {rangeText({ page, pageSize, total }, noun)}
        {list.isRefreshing && <Spinner size="sm" label="Updating" className="pagination-spinner" />}
      </p>

      <div className="pagination-controls">
        {total > PAGE_SIZES[0] && (
          <Select value={String(pageSize)} onValueChange={(v) => list.setPageSize(Number(v))}>
            <SelectTrigger aria-label="Rows per page" className="pagination-size">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PAGE_SIZES.map((n) => (
                <SelectItem key={n} value={String(n)}>{n} per page</SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        {pages > 1 && (
          <div className="pagination-pages">
            <Button variant="outline" size="icon" aria-label="Previous page" disabled={page <= 1} onClick={() => list.setPage(page - 1)}>
              <ChevronLeft size={16} />
            </Button>
            <span className="pagination-compact" aria-hidden="true">Page {page} of {pages}</span>
            <ol className="pagination-numbers">
              {pageWindow(page, pages).map((p, i) =>
                p === "…" ? (
                  <li key={`gap-${i}`} className="pagination-gap" aria-hidden="true">…</li>
                ) : (
                  <li key={p}>
                    <button
                      type="button"
                      className={`pagination-number${p === page ? " is-current" : ""}`}
                      aria-label={`Page ${p}`}
                      aria-current={p === page ? "page" : undefined}
                      onClick={() => list.setPage(p)}
                    >
                      {p}
                    </button>
                  </li>
                ),
              )}
            </ol>
            <Button variant="outline" size="icon" aria-label="Next page" disabled={page >= pages} onClick={() => list.setPage(page + 1)}>
              <ChevronRight size={16} />
            </Button>
          </div>
        )}
      </div>
    </nav>
  );
}
