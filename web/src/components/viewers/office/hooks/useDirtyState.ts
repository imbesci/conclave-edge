import type { ArtifactComment } from "@/lib/api";
import { registerUnsavedSource } from "@/lib/interface/unsaved-guard";
import { type ForwardedRef, useMemo, useRef, useState, useImperativeHandle, useEffect } from "react";
import type { OfficeViewerHandle } from "../office-viewer-types";

export function useDirtyState(comments: ArtifactComment[], ref: ForwardedRef<OfficeViewerHandle>) {
  const openComments = useMemo(
    () => comments.filter((c) => c.status === "open" && !c.deleted_at),
    [comments],
  );
  const dirtyRef = useRef(false);
  const [dirty, setDirty] = useState(false);
  const updateDirty = (val: boolean) => {
    dirtyRef.current = val;
    setDirty(val);
  };
  useImperativeHandle(ref, () => ({
    hasUnsavedChanges: () => dirtyRef.current,
  }));
  useEffect(
    () =>
      registerUnsavedSource(() =>
        dirtyRef.current ? "You have unsaved edits in the Office document." : null,
      ),
    [],
  );
  return { openComments, dirtyRef, dirty, updateDirty };
}
