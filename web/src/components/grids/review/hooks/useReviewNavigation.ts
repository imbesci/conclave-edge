import type { ArtifactDrawerHandle } from "@/components/viewers/artifact/artifact-drawer-props";
import { needsAttention, nextInFile } from "@/lib/grids/grid-review";
import type { GridColumn, GridRow } from "@/lib/grids/grid-types";
import { type RefObject, type Dispatch, type SetStateAction, useRef, useCallback, useState } from "react";
import type { ReviewPlace } from "../grid-review-types";

export function useReviewNavigation(
  onPlace: (place: ReviewPlace) => void,
  columns: GridColumn[],
): {
  drawerRef: RefObject<ArtifactDrawerHandle | null>;
  leave: (go: () => void) => void;
  panelRef: RefObject<HTMLElement | null>;
  filesOpen: boolean;
  setFilesOpen: Dispatch<SetStateAction<boolean>>;
  goTo: (rowId: string, columnId: string, opts?: { focusQuestion?: boolean }) => void;
  filterMode: "all" | "unchecked" | "attention";
  setFilterMode: Dispatch<SetStateAction<"all" | "unchecked" | "attention">>;
  openFile: (r: GridRow | null | undefined) => void;
} {
  const drawerRef = useRef<ArtifactDrawerHandle>(null);
  const leave = useCallback((go: () => void) => {
    if (drawerRef.current) drawerRef.current.ifDiscardable(go);
    else go();
  }, []);
  const panelRef = useRef<HTMLElement>(null);
  const [filesOpen, setFilesOpen] = useState(false);
  const goTo = useCallback(
    (rowId: string, columnId: string, opts?: { focusQuestion?: boolean }) => {
      setFilesOpen(false);
      leave(() => {
        onPlace({ rowId, columnId });
        if (opts?.focusQuestion) {
          window.requestAnimationFrame(() => {
            panelRef.current
              ?.querySelector<HTMLButtonElement>('[data-review-question][aria-expanded="true"]')
              ?.focus({ preventScroll: true });
          });
        }
      });
    },
    [leave, onPlace],
  );
  const [filterMode, setFilterMode] = useState<"all" | "unchecked" | "attention">("all");
  const openFile = useCallback(
    (r: GridRow | null | undefined) => {
      if (!r || !columns[0]) return;
      const colId =
        filterMode === "attention"
          ? (columns.find((c) => needsAttention(r, c.column_id))?.column_id ??
            nextInFile(r, columns, null) ??
            columns[0].column_id)
          : (nextInFile(r, columns, null) ?? columns[0].column_id);
      goTo(r.row_id, colId);
    },
    [columns, filterMode, goTo],
  );
  return { drawerRef, leave, panelRef, filesOpen, setFilesOpen, goTo, filterMode, setFilterMode, openFile };
}
