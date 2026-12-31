import type { ValueFilter } from "@/lib/grids/grid-filter";
import { needsCheck } from "@/lib/grids/grid-review";
import type { GridCellBrief, GridColumn, GridRow } from "@/lib/grids/grid-types";
import { useMemo } from "react";
import type { QuickFilter, SortState } from "../grid-types";

export function compareCells(
  a: GridCellBrief | undefined,
  b: GridCellBrief | undefined,
  col: GridColumn,
  dir: 1 | -1,
): number {
  const aHas = a?.stated === true;
  const bHas = b?.stated === true;
  if (aHas !== bHas) return aHas ? -1 : 1;
  if (!aHas) return 0;
  if (col.answer_type === "number" && typeof a?.value === "number" && typeof b?.value === "number")
    return (a.value - b.value) * dir;
  if (col.answer_type === "date" && typeof a?.value === "string" && typeof b?.value === "string")
    return a.value.localeCompare(b.value) * dir;
  if (col.answer_type === "yes_no" && typeof a?.value === "boolean" && typeof b?.value === "boolean")
    return (Number(a.value) - Number(b.value)) * dir;
  return String(a?.text ?? "").localeCompare(String(b?.text ?? "")) * dir;
}
type UseFilteredRowsOptions = {
  rows: GridRow[];
  columns: GridColumn[];
  filterCol: GridColumn | undefined;
  valueTest: ValueFilter | null;
  fileQuery: string;
  quickFilter: QuickFilter;
  sort: SortState;
};
export function useFilteredRows({
  rows,
  columns,
  filterCol,
  valueTest,
  fileQuery,
  quickFilter,
  sort,
}: UseFilteredRowsOptions) {
  const filteredRows = useMemo(() => {
    const fq = fileQuery.trim().toLowerCase();
    let list = rows.filter((r) => {
      if (fq && !r.name.toLowerCase().includes(fq)) return false;
      const cells = Object.values(r.cells);
      if (quickFilter === "unchecked" && !columns.some((c) => needsCheck(r, c.column_id))) return false;
      if (quickFilter === "flagged" && !cells.some((c) => Boolean(c.flag))) return false;
      if (
        quickFilter === "unanswered" &&
        !columns.some((col) => {
          const c = r.cells[col.column_id];
          return !c || c.stated === false || c.state !== "answered";
        })
      )
        return false;
      if (
        quickFilter === "failed" &&
        r.text_state !== "failed" &&
        r.text_state !== "no_text" &&
        !cells.some((c) => c.state === "failed" || Boolean(c.error))
      )
        return false;
      if (filterCol && valueTest && !valueTest.test(r.cells[filterCol.column_id])) return false;
      return true;
    });
    if (sort) {
      const dir: 1 | -1 = sort.dir === "asc" ? 1 : -1;
      list = [...list];
      if (sort.key === "file") list.sort((a, b) => a.name.localeCompare(b.name) * dir);
      else {
        const col = columns.find((c) => c.column_id === sort.key);
        if (col) list.sort((a, b) => compareCells(a.cells[col.column_id], b.cells[col.column_id], col, dir));
      }
    }
    return list;
  }, [rows, columns, fileQuery, quickFilter, filterCol, valueTest, sort]);
  return filteredRows;
}
