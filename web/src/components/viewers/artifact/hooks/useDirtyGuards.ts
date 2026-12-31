import type { EmbeddedDiagramPanelHandle } from "@/components/diagrams/card/EmbeddedDiagramPanel";
import type { DirectEditorHandle } from "@/components/review/editor/DirectEditor";
import { ifDiscardable } from "@/lib/interface/unsaved-guard";
import { useRef, useCallback } from "react";
import type { OfficeViewerHandle } from "../../office/office-viewer-types";

export function useDirtyGuards() {
  const officeRef = useRef<OfficeViewerHandle>(null);
  const directEditorRef = useRef<DirectEditorHandle>(null);
  const embeddedDiagramRef = useRef<EmbeddedDiagramPanelHandle>(null);
  const getDirtyReason = useCallback((): string | null => {
    if (officeRef.current?.hasUnsavedChanges()) {
      return "You have unsaved edits in the Office document.";
    }
    if (directEditorRef.current?.hasUnsavedChanges()) {
      return "You have unsaved edits to this document.";
    }
    if (embeddedDiagramRef.current?.hasUnsavedChanges()) {
      return "You have unsaved diagram edits.";
    }
    return null;
  }, []);
  const ifDocDiscardable = useCallback(
    (proceed: () => void) => ifDiscardable(proceed, getDirtyReason),
    [getDirtyReason],
  );
  return { officeRef, directEditorRef, embeddedDiagramRef, ifDocDiscardable };
}
