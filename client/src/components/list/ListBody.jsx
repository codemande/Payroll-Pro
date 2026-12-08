import { AlertCircle, SearchX } from "lucide-react";
import { Button } from "../ui/button";
import { LoadingState } from "../ui/spinner";
import EmptyState from "../EmptyState";
import "../../styles/lists.css";

// Everything around a list's rows in one place: loading spinner, error, "nothing here yet" (empty prop),
// "no results for these filters" with a Clear filters button, and the rows themselves (children).
export default function ListBody({ list, noun, loadingLabel, empty, children }) {
  if (list.isLoading) return <LoadingState label={loadingLabel ?? `Loading ${noun}...`} />;

  if (list.isError) {
    return (
      <EmptyState
        icon={AlertCircle}
        title={`Could not load ${noun}`}
        description="Something went wrong while fetching your data."
        action={<Button variant="outline" onClick={() => list.refetch()}>Try again</Button>}
      />
    );
  }

  if (list.total === 0) {
    if (list.hasFilters) {
      const q = list.state.q.trim();
      return (
        <EmptyState
          icon={SearchX}
          title={`No ${noun} match these filters`}
          description={q ? `Nothing found for "${q}" with the current filters. Check the spelling or loosen a filter.` : "Nothing matches the current filters. Loosen a filter or clear them all."}
          action={<Button variant="outline" onClick={list.clearFilters}>Clear filters</Button>}
        />
      );
    }
    return empty;
  }

  return <div className={`list-results${list.isRefreshing ? " is-refreshing" : ""}`} aria-busy={list.isRefreshing || undefined}>{children}</div>;
}
