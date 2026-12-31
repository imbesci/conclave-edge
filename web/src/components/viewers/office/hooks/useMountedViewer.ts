import { useEffect, useRef, type RefObject } from "react";
import { api } from "@/lib/api";
import { preloadOfficeViewer } from "@/lib/files/viewer-preload";
import type { DocumentBlock } from "@/lib/review/review-types";
import { mountDocument } from "../logic/mounting/mount-document";
import { mountSlides } from "../logic/mounting/mount-slides";
import { mountWorkbook } from "../logic/mounting/mount-workbook";
import type { MountedViewer, MountingPlace } from "../logic/mounting/mounting-types";
import type { MountedHandle, OfficeKind } from "../office-viewer-types";
import type { useViewerState } from "./useViewerState";

type UseMountedViewerOptions = {
  artifactId: string;
  fileName: string;
  kind: OfficeKind;
  isDark: boolean;
  blocksRef: RefObject<DocumentBlock[]>;
  view: ReturnType<typeof useViewerState>;
  updateDirty: (dirty: boolean) => void;
};

export function useMountedViewer({
  artifactId,
  fileName,
  kind,
  isDark,
  blocksRef,
  view,
  updateDirty,
}: UseMountedViewerOptions) {
  const mountRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<MountedHandle | undefined>(undefined);
  const unsubscribeRef = useRef<(() => void) | undefined>(undefined);
  const mountSeqRef = useRef(0);

  useEffect(() => {
    const el = mountRef.current;
    if (!artifactId || !el) return;

    const seq = ++mountSeqRef.current;
    const isCurrent = () => mountSeqRef.current === seq;
    const unmount = () => {
      quietly(unsubscribeRef.current);
      unsubscribeRef.current = undefined;
      quietly(handleRef.current?.destroy);
      handleRef.current = undefined;
      el.innerHTML = "";
    };
    unmount();
    view.reset();
    updateDirty(false);

    void (async () => {
      try {
        const [{ bytes }, library] = await Promise.all([
          api.artifactBytes(artifactId),
          preloadOfficeViewer(kind),
        ]);
        if (!isCurrent()) return;
        const place = { el, bytes, fileName, isDark, isCurrent, blocksRef, view, updateDirty };
        const mounted = mountKind(kind, library, place);
        unsubscribeRef.current = mounted.unsubscribe;
        handleRef.current = mounted.handle;
        if (isCurrent()) view.setLoading(false);
      } catch (err) {
        if (isCurrent()) {
          view.setLoading(false);
          view.setInitError((err as Error).message || "Failed to load Office viewer.");
        }
      }
    })();

    return () => {
      if (isCurrent()) mountSeqRef.current++;
      unmount();
    };
  }, [artifactId, kind, fileName]);

  return { mountRef, handleRef };
}

function mountKind(kind: OfficeKind, library: unknown, place: MountingPlace): MountedViewer {
  if (kind === "docx") return mountDocument(library as typeof import("@extend-ai/react-docx/vanilla"), place);
  if (kind === "xlsx") return mountWorkbook(library as typeof import("@extend-ai/react-xlsx/vanilla"), place);
  return mountSlides(library as typeof import("@extend-ai/react-pptx/vanilla"), place);
}

function quietly(stop: (() => void) | undefined) {
  try {
    stop?.();
  } catch {}
}
