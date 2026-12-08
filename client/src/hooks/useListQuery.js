import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import api from "../services/api";
import {
  ALL,
  activeChips,
  alignSelection,
  bulkTarget,
  emptySelection,
  filterParams,
  hasActiveFilters,
  isSelected,
  listApiParams,
  nextSort,
  pageSelectionState,
  parseListState,
  selectAllMatching,
  selectionCount,
  selectionSignature,
  toggleRow,
  togglePage,
  writeListState,
} from "../lib/listState";

const SEARCH_DEBOUNCE_MS = 300;

// One hook behind every list page: search, filters, sorting and pagination, kept in the URL query string.
//
//   const list = useListQuery({ queryKey: ["employees"], url: "/employees", config: employeesList });
//
// - The URL is the single source of truth, so views are shareable and back / forward work.
//   Search typing is debounced and replaces the history entry; filters, sorting and paging add one.
// - queryKey should start with the key other pages already invalidate (["employees"]) so edits refresh the list.
// - ns keeps two lists on one page apart ("ded." / "sal." prefixes).
// - extraParams are sent with every request (a year, a run id...) and are part of the cache key.
export function useListQuery({ queryKey, url, config, ns = "", extraParams, enabled = true }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const searchString = searchParams.toString();
  const state = useMemo(() => parseListState(searchString, config, ns), [searchString, config, ns]);

  // Change part of the state. Anything but paging itself goes back to page 1.
  const update = useCallback(
    (patch, { replace = false } = {}) => {
      setSearchParams(
        (prev) => {
          const current = parseListState(prev, config, ns);
          const next = { ...current, ...patch, filters: { ...current.filters, ...(patch.filters ?? {}) } };
          if (patch.page === undefined) next.page = 1;
          return writeListState(prev, next, config, ns);
        },
        { replace },
      );
    },
    [setSearchParams, config, ns],
  );

  /* ---- search box: local text, pushed to the URL after a pause ---- */
  const [text, setText] = useState(state.q);
  const [seenQ, setSeenQ] = useState(state.q); // the q we last saw in the URL
  const [pushedQ, setPushedQ] = useState(state.q); // the q this hook last wrote
  if (state.q !== seenQ) {
    // The URL changed. If we did not cause it (back button, "Clear filters", a shared link) show it in the box.
    setSeenQ(state.q);
    if (state.q !== pushedQ) {
      setText(state.q);
      setPushedQ(state.q);
    }
  }

  useEffect(() => {
    const wanted = text.trim();
    if (wanted === state.q) return undefined;
    const timer = setTimeout(() => {
      setPushedQ(wanted);
      update({ q: wanted }, { replace: true });
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text, state.q, update]);

  /* ---- data ---- */
  const params = useMemo(() => ({ ...listApiParams(state, config), ...(extraParams ?? {}) }), [state, config, extraParams]);
  const query = useQuery({
    queryKey: [...queryKey, "list", ns, params],
    queryFn: async () => (await api.get(url, { params })).data,
    placeholderData: keepPreviousData,
    enabled,
  });
  const data = query.data;
  const items = data?.items ?? [];
  const page = data?.page ?? state.page;

  // The server answers with the last page when the asked page is past the end (e.g. after deleting its last row).
  // Put that page in the URL too.
  useEffect(() => {
    if (data && !query.isPlaceholderData && data.page !== state.page) update({ page: data.page }, { replace: true });
  }, [data, query.isPlaceholderData, state.page, update]);

  const setFilter = useCallback((name, value) => update({ filters: { [name]: value || ALL } }), [update]);
  const clearFilters = useCallback(() => {
    setText("");
    setPushedQ("");
    update({ q: "", filters: Object.fromEntries(Object.keys(config.filters ?? {}).map((n) => [n, ALL])) });
  }, [update, config]);

  return {
    config,
    state,
    params,
    // data
    data,
    items,
    total: data?.total ?? 0,
    page,
    pages: data?.pages ?? 1,
    pageSize: state.pageSize,
    isLoading: query.isLoading,
    isError: query.isError,
    isFetching: query.isFetching,
    isRefreshing: query.isFetching && query.isPlaceholderData, // showing the previous results while new ones load
    refetch: query.refetch,
    // search
    text,
    setText,
    // filters
    hasFilters: hasActiveFilters(state, config),
    chips: (filterOptions) => activeChips(state, config, filterOptions),
    setFilter,
    removeChip: (name) => {
      if (name !== "q") return setFilter(name, ALL);
      setText("");
      setPushedQ("");
      return update({ q: "" });
    },
    clearFilters,
    // sorting and paging
    setSort: (sort, dir) => update({ sort, dir }),
    toggleSort: (key) => update(nextSort(state, key, config)),
    setPage: (p) => update({ page: Math.max(1, p) }),
    setPageSize: (pageSize) => update({ pageSize }),
    // everything except paging: the "filters" part of a request (exports, "select all matching")
    filterParams: filterParams(state, config),
  };
}

// Ticked rows for a list, possibly across pages. The selection belongs to one search + filter combination:
// changing either starts a new, empty selection (page and sort changes keep it).
export function useListSelection(list, idOf = (r) => r.id) {
  const signature = selectionSignature(list.state);
  const [stored, setStored] = useState(() => emptySelection(signature));
  const sel = alignSelection(stored, signature);
  if (sel !== stored) setStored(sel);

  const items = list.items;
  return {
    count: selectionCount(sel, list.total),
    allMatching: sel.allMatching,
    isSelected: (row) => isSelected(sel, row, idOf),
    pageState: pageSelectionState(sel, items, idOf),
    toggle: (row) => setStored(toggleRow(sel, row, items, idOf)),
    togglePage: () => setStored(togglePage(sel, items, idOf)),
    selectAllMatching: () => setStored(selectAllMatching(sel)),
    clear: () => setStored(emptySelection(signature)),
    // The rows ticked individually (not available for "all matching": fetch them with list.filterParams)
    rows: [...sel.rows.values()],
    // Request body for a bulk action
    target: () => bulkTarget(sel, list.state, list.config, idOf),
  };
}
