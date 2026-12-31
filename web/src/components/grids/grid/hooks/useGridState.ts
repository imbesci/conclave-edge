import { closeEvidencePanel } from "@/components/viewers/evidence/evidence-viewer-helpers";
import { useOpenEvidence } from "@/components/viewers/evidence/EvidenceLink";
import { valueFilter } from "@/lib/grids/grid-filter";
import type { GridQuestion } from "@/lib/grids/grid-types";
import type { AppRoute } from "@/lib/navigation/route-types";
import { useRef, useState, useEffect, useMemo } from "react";
import type { ReviewPlace } from "../../review/grid-review-types";
import type { SortState, QuickFilter } from "../grid-types";
import { useColumnMenu } from "./useColumnMenu";
import { useFilteredRows } from "./useFilteredRows";
import { useGridData } from "./useGridData";

export function useGridState(
  gridId: string,
  navigate: (route: AppRoute, replace?: boolean) => void,
  signInCount: number,
  onAuthExpired: (() => void) | undefined,
) {
  const openEvidence = useOpenEvidence();
  const onAuthExpiredRef = useRef(onAuthExpired);
  onAuthExpiredRef.current = onAuthExpired;
  const [reviewPlace, setReviewPlace] = useState<ReviewPlace | null>(null);
  const review = (place?: ReviewPlace | null) => {
    if (place) setReviewPlace(place);
    navigate({ view: "grid", gridId, review: true });
  };
  const [saveSetOpen, setSaveSetOpen] = useState(false);
  const [selected, setSelected] = useState<{ rowId: string; columnId: string } | null>(null);
  const [addFilesOpen, setAddFilesOpen] = useState(false);
  const [addColOpen, setAddColOpen] = useState(false);
  const [editCol, setEditCol] = useState<{ columnId: string; draft: GridQuestion } | null>(null);
  useEffect(() => {
    if (selected || addFilesOpen || addColOpen || editCol || saveSetOpen) closeEvidencePanel();
  }, [selected?.rowId, selected?.columnId, addFilesOpen, addColOpen, editCol, saveSetOpen]);
  const gridData = useGridData(gridId, signInCount, onAuthExpiredRef, setSelected);
  const { grid, rows } = gridData;
  const columnMenu = useColumnMenu();
  const columns = grid?.columns ?? [];
  const [filterColId, setFilterColId] = useState("");
  const filterCol = filterColId ? columns.find((c) => c.column_id === filterColId) : undefined;
  const [filterVal, setFilterVal] = useState("");
  const valueTest = useMemo(
    () => (filterCol ? valueFilter(filterVal, filterCol) : null),
    [filterCol, filterVal],
  );
  const [sort, setSort] = useState<SortState>(null);
  const [fileQuery, setFileQuery] = useState("");
  const [quickFilter, setQuickFilter] = useState<QuickFilter>("all");
  const filteredRows = useFilteredRows({ rows, columns, filterCol, valueTest, fileQuery, quickFilter, sort });
  return {
    openEvidence,
    reviewPlace,
    setReviewPlace,
    review,
    saveSetOpen,
    setSaveSetOpen,
    selected,
    setSelected,
    addFilesOpen,
    setAddFilesOpen,
    addColOpen,
    setAddColOpen,
    editCol,
    setEditCol,
    gridData,
    columnMenu,
    columns,
    filterColId,
    setFilterColId,
    filterCol,
    filterVal,
    setFilterVal,
    valueTest,
    sort,
    setSort,
    fileQuery,
    setFileQuery,
    quickFilter,
    setQuickFilter,
    filteredRows,
  };
}
