import { useState } from "react";
import { Search, SlidersHorizontal, X } from "lucide-react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { ALL, sortOptions, parseSortOption } from "../../lib/listState";
import "../../styles/lists.css";

// Search box, filter selects, sort select and chips for one list. Children go on the right (exports...).
//
//   <ListToolbar list={list} searchLabel="Search employees" placeholder="Name, number or position"
//                filterOptions={{ positionId: positions.map(...) }} sortInHeader>
//     <Button>Export</Button>
//   </ListToolbar>
//
// filterOptions: options for filters marked `dynamic` in the config.
// sortInHeader: the table has sortable column headers on wide screens, so the "Sort by" select is only shown
// on phones (where headers are hidden). Card grids leave it off so the select is always there.
// compact: for the small lists inside cards; the filters are always visible instead of folding on phones.
export default function ListToolbar({ list, searchLabel, placeholder, filterOptions = {}, sortInHeader = false, compact = false, children }) {
  const { config, state } = list;
  const [open, setOpen] = useState(false);
  const filters = Object.entries(config.filters ?? {});
  const chips = list.chips(filterOptions);
  const options = sortOptions(config);
  const activeCount = chips.filter((c) => c.name !== "q").length;

  return (
    <div className={`list-toolbar-wrap${compact ? " list-compact" : ""}`}>
      <div className="list-toolbar">
        <div className="list-search">
          <Search size={16} className="list-search-icon" aria-hidden="true" />
          <Input
            type="search"
            aria-label={searchLabel}
            placeholder={placeholder}
            value={list.text}
            maxLength={100}
            onChange={(e) => list.setText(e.target.value)}
            className="list-search-input"
          />
          {list.text && (
            <button type="button" className="list-search-clear" aria-label="Clear search" onClick={() => list.removeChip("q")}>
              <X size={14} />
            </button>
          )}
        </div>

        {(filters.length > 0 || options.length > 0) && (
          <Button
            type="button"
            variant="outline"
            className="list-filters-toggle"
            aria-expanded={open}
            aria-controls="list-filter-panel"
            onClick={() => setOpen((v) => !v)}
          >
            <SlidersHorizontal size={16} /> Filters &amp; sort
            {activeCount > 0 && <span className="list-count-badge" aria-label={`${activeCount} active`}>{activeCount}</span>}
          </Button>
        )}

        <div id="list-filter-panel" className={`list-filters${open ? " is-open" : ""}`}>
          {filters.map(([name, f]) => {
            if (f.type === "date") {
              const value = state.filters[name] === ALL ? "" : state.filters[name];
              return (
                <label key={name} className="list-date-filter">
                  <span className="list-date-label">{f.label}</span>
                  <Input type="date" aria-label={f.label} value={value} onChange={(e) => list.setFilter(name, e.target.value)} className="list-date-input" />
                </label>
              );
            }
            const opts = f.dynamic ? filterOptions[name] ?? [] : f.options;
            const value = state.filters[name] ?? ALL;
            // A value from a shared link that is not in the options (yet) still shows up instead of an empty select
            const known = value === ALL || opts.some((o) => o.value === value);
            return (
              <Select key={name} value={value} onValueChange={(v) => list.setFilter(name, v)}>
                <SelectTrigger aria-label={`Filter by ${f.label.toLowerCase()}`} className="list-filter-select">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>{f.allLabel}</SelectItem>
                  {!known && <SelectItem value={value}>{value}</SelectItem>}
                  {opts.map((o) => (
                    <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            );
          })}
          {options.length > 0 && (
            <Select
              value={`${state.sort}:${state.dir}`}
              onValueChange={(v) => {
                const { sort, dir } = parseSortOption(v);
                list.setSort(sort, dir);
              }}
            >
              <SelectTrigger aria-label="Sort by" className={`list-filter-select${sortInHeader ? " list-sort-phone-only" : ""}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {options.map((o) => (
                  <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {list.hasFilters && (
            <Button type="button" variant="ghost" size="sm" onClick={list.clearFilters}>
              Clear filters
            </Button>
          )}
        </div>

        {children && <div className="list-toolbar-actions">{children}</div>}
      </div>

      {chips.length > 0 && (
        <ul className="list-chips" aria-label="Active filters">
          {chips.map((c) => (
            <li key={c.name} className="list-chip">
              <span>
                <span className="list-chip-label">{c.label}:</span> {c.valueLabel}
              </span>
              <button type="button" aria-label={`Remove ${c.label.toLowerCase()} filter`} onClick={() => list.removeChip(c.name)}>
                <X size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
