import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import "../../styles/lists.css";

// A sortable table header. Click to sort, click again to reverse. Works with a keyboard and tells screen
// readers the current order through aria-sort.
export default function SortHeader({ list, sortKey, align = "left", children }) {
  const active = list.state.sort === sortKey;
  const dir = list.state.dir;
  const Icon = !active ? ArrowUpDown : dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <th className={`text-${align}`} aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : "none"}>
      <button type="button" className={`sort-btn${active ? " is-active" : ""}`} onClick={() => list.toggleSort(sortKey)}>
        {children}
        <Icon size={13} aria-hidden="true" />
      </button>
    </th>
  );
}
