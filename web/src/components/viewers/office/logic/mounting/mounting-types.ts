import type { RefObject } from "react";
import type { DocumentBlock } from "@/lib/review/review-types";
import type { useViewerState } from "../../hooks/useViewerState";
import type { MountedHandle } from "../../office-viewer-types";

export type MountingPlace = {
  el: HTMLDivElement;
  bytes: ArrayBuffer;
  fileName: string;
  isDark: boolean;
  isCurrent: () => boolean;
  blocksRef: RefObject<DocumentBlock[]>;
  view: ReturnType<typeof useViewerState>;
  updateDirty: (dirty: boolean) => void;
};

export type MountedViewer = { handle: MountedHandle; unsubscribe: () => void };
