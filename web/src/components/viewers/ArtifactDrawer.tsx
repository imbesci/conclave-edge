import { Menu, MenuItem } from "../ui/Menu";
import {
  Download,
  FileDiff,
  FileText,
  GitCompare,
  GitFork,
  Maximize2,
  Minimize2,
  Pencil,
  Sparkles,
  X,
} from "lucide-react";
import {
  type Dispatch,
  forwardRef,
  type RefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { startVisibleInterval } from "@/lib/visibility-poll";

import {
  api,
  type ArtifactVersion,
  getCachedSpace,
  invalidateArtifactDetail,
  type Artifact,
  type ArtifactComment,
  type ArtifactDetail,
  type ChartSpec,
  type DiffResult,
  type Person,
  type ThreadModelPref,
  type ChunkRow,
} from "@/lib/api";
import { prefetchDocument, preloadViewerForMode } from "@/lib/viewer-preload";
import { parseChartSpec } from "@/lib/chart-spec";
import { triggerBlobDownload, type SelectedDiagramElement } from "@/lib/diagrams";
import {
  reviewApi,
  type ArtifactReview,
  type DocumentBlock,
  type ReviewAnchor,
  type ReviewRole,
  type TrackedChange,
} from "@/lib/review";
import { blockWithQuote, findable } from "@/lib/doc-blocks";
import { SpaceContext, useSpace } from "@/lib/space-context";
import { useFeature } from "@/lib/feature-flags";
import { ifDiscardable } from "@/lib/unsaved-guard";
import { cn, dateTime, formatBytes, typingInField } from "@/lib/utils";
import { CommentsPanel } from "../review/CommentsPanel";
import { DirectEditor, type DirectEditorHandle } from "../review/DirectEditor";
import { PdfReviewViewer } from "../review/PdfReviewViewer";
import { TextReviewViewer } from "../review/TextReviewViewer";
import { TrackedChangesPanel } from "../review/TrackedChangesPanel";
import "../review/review.css";
import { ArtifactActionSlots } from "../slots/artifact-slots";
import { RenderErrorBoundary } from "../ui/ErrorBoundary";
import { Button } from "../ui/primitives";
import { ModeSelect } from "../ui/ModeSelect";
import { ExtractedTextTab } from "../grids/ExtractedTextTab";
import { InlineChart } from "./InlineChart";
import { MermaidDiagram, type MermaidDiagramHandle } from "./MermaidDiagram";
import { OfficeViewer, type OfficeKind, type OfficeViewerHandle } from "./OfficeViewer";
import { SandboxedArtifactFrame } from "./SandboxedArtifactFrame";
import { EmbeddedDiagramPanel, type EmbeddedDiagramPanelHandle } from "../diagrams/EmbeddedDiagramPanel";
import { WorkbookCheckPanel } from "../verification/WorkbookCheckPanel";

export type ArtifactDrawerHandle = {
  ifDiscardable: (proceed: () => void) => void;
};

type ArtifactDrawerProps = {
  spaceId: string;
  me?: string;
  artifactId: string;
  initialPage?: number | null;
  initialOrd?: number | null;
  initialFocusAnchor?: ReviewAnchor | null;
  initialCommentId?: string | null;
  initialReviewId?: string | null;
  highlight?: string | null;
  jump?: number;
  people?: Person[];
  modelPref?: ThreadModelPref;
  liveRefreshTick?: number;
  escapeDisabled?: boolean;
  layout?: "split" | "panel" | "embedded";
  onClose: () => void;
  onSelectArtifact: (artifactId: string) => void;
  onCompareVersions?: (pair: { leftId: string; rightId: string }) => void;
  onShowDiffResult?: (diff: DiffResult) => void;
  onRevised?: (ev: { task_id: string }) => void;
  onVersionSaved?: (created: Artifact) => void;
  onLineage?: (artifactId: string) => void;
  onFullChange?: (full: boolean) => void;
};

const WIDTH_STORAGE_KEY = "conclave.artifactWidth";
const PANEL_WIDTH_STORAGE_KEY = "conclave.sourcePanelWidth";
const DEFAULT_WIDTH = 660;
const MIN_WIDTH = 380;

const DIRECT_EDIT_MODES = new Set(["markdown", "chart", "html", "svg", "mermaid", "text", "csv", "json"]);

const QUICK_REVISIONS = [
  { label: "Tighten summary", prompt: "Tighten the executive summary to be punchier and decision-ready." },
  {
    label: "Audit citations",
    prompt: "Verify all numbers and claims against our cited sources and flag any gaps.",
  },
  {
    label: "Add sensitivity",
    prompt: "Add a downside / base / upside sensitivity breakdown with clear assumptions.",
  },
  {
    label: "Polish formatting",
    prompt: "Improve structure, tables, and visual hierarchy for an executive audience.",
  },
];

function effectiveRenderMode(artifact?: Artifact): string {
  if (!artifact) return "file";
  const explicit = (artifact.render_mode || "").toLowerCase();
  if (explicit && explicit !== "file") return explicit;
  const name = (artifact.name || "").toLowerCase();
  const kind = (artifact.kind || "").toLowerCase();
  if (kind === "chart" || name.endsWith(".chart.json")) return "chart";
  if (kind === "diagram") return "diagram";
  if (kind === "mermaid" || name.endsWith(".mmd") || name.endsWith(".mermaid")) return "mermaid";
  if (kind === "html" || name.endsWith(".html") || name.endsWith(".htm")) return "html";
  if (kind === "svg" || name.endsWith(".svg")) return "svg";
  if (kind === "markdown" || name.endsWith(".md") || name.endsWith(".markdown")) return "markdown";
  if (kind === "docx" || name.endsWith(".docx")) return "docx";
  if (kind === "xlsx" || name.endsWith(".xlsx")) return "xlsx";
  if (kind === "pptx" || name.endsWith(".pptx") || name.endsWith(".potx")) return "pptx";
  if (kind === "pdf" || name.endsWith(".pdf")) return "pdf";
  if (
    kind === "image" ||
    /\.(png|jpe?g|gif|webp|bmp)$/i.test(name) ||
    (artifact.mime_type || "").startsWith("image/")
  ) {
    return "image";
  }
  if (kind === "csv" || name.endsWith(".csv")) return "csv";
  if (kind === "json" || name.endsWith(".json")) return "json";
  if (kind === "text" || /\.(txt|log|py|ts|js|sql|yaml|yml)$/i.test(name)) return "text";
  return "file";
}

const MARKS_QUOTES = new Set(["markdown", "text", "json"]);

function readInitialWidth(panel: boolean): number {
  try {
    const raw = Number(localStorage.getItem(panel ? PANEL_WIDTH_STORAGE_KEY : WIDTH_STORAGE_KEY));
    if (Number.isFinite(raw) && raw >= MIN_WIDTH && raw <= 4000) return raw;
  } catch {}
  return panel
    ? Math.max(DEFAULT_WIDTH, Math.min(1100, Math.round(window.innerWidth * 0.62)))
    : DEFAULT_WIDTH;
}

function useEffectivePeople(
  spaceId: string,
  people: Person[] | undefined,
  setFetchedClosed: Dispatch<SetStateAction<boolean>>,
) {
  const [fetchedPeople, setFetchedPeople] = useState<Person[]>([]);
  useEffect(() => {
    if ((people && people.length > 0) || !spaceId) {
      setFetchedPeople([]);
      return;
    }
    let alive = true;
    setFetchedPeople([]);
    setFetchedClosed(false);
    void api
      .space(spaceId)
      .then((sp) => {
        if (!alive) return;
        setFetchedPeople(sp.people ?? []);
        setFetchedClosed(Boolean(sp.closed_at));
      })
      .catch(() => {
        if (alive) setFetchedPeople([]);
      });
    return () => {
      alive = false;
    };
  }, [spaceId, people]);
  const effectivePeople = people && people.length > 0 ? people : fetchedPeople;
  return effectivePeople;
}

function useDirtyGuards() {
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

function useDrawerSize(
  layout: "split" | "panel" | "embedded",
  onFullChange: ((full: boolean) => void) | undefined,
) {
  const drawerRef = useRef<HTMLElement>(null);
  const computeBounds = useCallback(() => {
    if (layout === "panel") return { maxW: Math.max(320, window.innerWidth), shouldOverlay: false };
    const shellW =
      drawerRef.current?.parentElement?.clientWidth ||
      Math.max(320, window.innerWidth - (window.innerWidth > 960 ? 244 : 0));
    const minChatW = 360;
    const shouldOverlay = window.innerWidth <= 960 || shellW < MIN_WIDTH + minChatW;
    const maxW = shouldOverlay
      ? Math.max(MIN_WIDTH, Math.min(960, window.innerWidth))
      : Math.max(MIN_WIDTH, Math.min(1200, shellW - minChatW));
    return { maxW, shouldOverlay };
  }, [layout]);
  const [drawerWidth, setDrawerWidth] = useState<number>(() => readInitialWidth(layout === "panel"));
  const [maxDrawerWidth, setMaxDrawerWidth] = useState<number>(1100);
  const persistWidth = useCallback(
    (w: number) => {
      const { maxW } = computeBounds();
      const clamped = Math.min(maxW, Math.max(MIN_WIDTH, Math.round(w)));
      setMaxDrawerWidth(maxW);
      setDrawerWidth(clamped);
      try {
        localStorage.setItem(
          layout === "panel" ? PANEL_WIDTH_STORAGE_KEY : WIDTH_STORAGE_KEY,
          String(clamped),
        );
      } catch {}
    },
    [computeBounds, layout],
  );
  const [overlayMode, setOverlayMode] = useState<boolean>(false);
  useEffect(() => {
    if (layout === "embedded") return;
    const syncBounds = () => {
      const { maxW, shouldOverlay } = computeBounds();
      setOverlayMode(shouldOverlay);
      setMaxDrawerWidth(maxW);
      setDrawerWidth((prev) => Math.min(maxW, Math.max(MIN_WIDTH, prev)));
    };
    syncBounds();
    window.addEventListener("resize", syncBounds);
    const parent = drawerRef.current?.parentElement;
    const ro = typeof ResizeObserver !== "undefined" && parent ? new ResizeObserver(syncBounds) : null;
    if (ro && parent) ro.observe(parent);
    return () => {
      window.removeEventListener("resize", syncBounds);
      ro?.disconnect();
    };
  }, [computeBounds, layout]);
  const [resizing, setResizing] = useState(false);
  const startResize = (e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = drawerWidth;
    setResizing(true);
    const onMove = (ev: PointerEvent) => persistWidth(startW + (startX - ev.clientX));
    const onUp = () => {
      setResizing(false);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };
  const onFullChangeRef = useRef(onFullChange);
  onFullChangeRef.current = onFullChange;
  const [full, setFull] = useState(false);
  useEffect(() => {
    onFullChangeRef.current?.(full);
  }, [full]);
  useEffect(() => () => onFullChangeRef.current?.(false), []);
  useEffect(() => {
    if (!full) return;
    const blockingOverlay =
      layout === "panel"
        ? ".evidence-modal-layer .overlay, .cmdk-overlay, .confirm-overlay, [data-testid='conclave-reauth-overlay'], [role='menu']:not([hidden]), [role='listbox']"
        : ".overlay, [role='menu']:not([hidden]), [role='listbox']";
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector(blockingOverlay)) return;
      if (typingInField(e.target)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setFull(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
    };
  }, [full, layout]);
  return {
    drawerRef,
    computeBounds,
    drawerWidth,
    maxDrawerWidth,
    persistWidth,
    overlayMode,
    resizing,
    startResize,
    full,
    setFull,
  };
}

type UseArtifactReviewsOptions = {
  spaceId: string;
  artifactId: string;
  escapeDisabled: boolean;
  setDetail: Dispatch<SetStateAction<ArtifactDetail | undefined>>;
  requestClose: () => void;
};

function useArtifactReviews({
  spaceId,
  artifactId,
  escapeDisabled,
  setDetail,
  requestClose,
}: UseArtifactReviewsOptions) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (escapeDisabled || e.defaultPrevented) return;
      if (e.key !== "Escape") return;
      if (document.querySelector('[data-testid="conclave-command-palette"]')) return;
      if (e.target instanceof Element && e.target.closest(".office-canvas")) return;
      if (typingInField(e.target)) return;
      e.preventDefault();
      requestClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [escapeDisabled, requestClose]);
  const loadSeqRef = useRef(0);
  const refreshComments = useCallback(async () => {
    const seq = loadSeqRef.current;
    invalidateArtifactDetail(artifactId);
    try {
      const fresh = await reviewApi.listComments(spaceId, artifactId);
      if (loadSeqRef.current !== seq) return;
      setDetail((d) => (d ? { ...d, comments: fresh } : d));
    } catch {}
  }, [spaceId, artifactId]);
  const [reviews, setReviews] = useState<ArtifactReview[]>([]);
  const reviewsRef = useRef<ArtifactReview[]>([]);
  const refreshReviews = useCallback(async () => {
    const seq = loadSeqRef.current;
    try {
      const fresh = await reviewApi.listReviews(spaceId, artifactId);
      if (loadSeqRef.current !== seq) return;
      setReviews(fresh);
      const done = fresh[0];
      const before = reviewsRef.current.find((r) => r.review_id === done?.review_id);
      if (done && done.status !== before?.status && (done.status === "done" || done.status === "stale")) {
        invalidateArtifactDetail(artifactId);
        const d = await api.artifactDetail(spaceId, artifactId, { fresh: true });
        if (loadSeqRef.current !== seq) return;
        setDetail(d);
      }
      reviewsRef.current = fresh;
    } catch {}
  }, [spaceId, artifactId]);
  return { loadSeqRef, refreshComments, reviews, setReviews, reviewsRef, refreshReviews };
}

type FocusInitialLocationOptions = {
  initialPage: number | null;
  initialOrd: number | null;
  initialFocusAnchor: ReviewAnchor | null;
  highlight: string | null;
  setTab: Dispatch<SetStateAction<"preview" | "edit" | "changes" | "extracted" | "formulas" | "comments">>;
  setFocusAnchor: Dispatch<SetStateAction<ReviewAnchor | null>>;
  m: string;
  hasExtracted: boolean;
};

function focusInitialLocation({
  initialPage,
  initialOrd,
  initialFocusAnchor,
  highlight,
  setTab,
  setFocusAnchor,
  m,
  hasExtracted,
}: FocusInitialLocationOptions) {
  if (m === "pdf" && !initialFocusAnchor && ((initialPage && initialPage >= 1) || highlight)) {
    setTab("preview");
  } else if (m === "pptx" && !initialFocusAnchor && initialPage && initialPage >= 1) {
    setFocusAnchor({
      kind: "slide",
      slide: initialPage,
      ...(highlight ? { quote: findable(highlight) } : {}),
    });
    setTab("preview");
  } else if (highlight && !initialFocusAnchor && (m === "docx" || MARKS_QUOTES.has(m))) {
    setTab("preview");
  } else if (initialFocusAnchor) {
    if (m === "xlsx" || m === "csv" || m === "docx" || m === "pptx") {
      setFocusAnchor({ ...initialFocusAnchor });
      setTab("preview");
    } else if (hasExtracted) {
      setTab("extracted");
    } else {
      setTab("preview");
    }
  } else if (
    ((initialPage && initialPage >= 1) || (initialOrd != null && initialOrd >= 0) || highlight) &&
    !hasExtracted
  ) {
    setTab("preview");
  }
}

type UseArtifactContentOptions = {
  artifactId: string;
  detail: ArtifactDetail | undefined;
  loadedText: string | null;
  setLoadedText: Dispatch<SetStateAction<string | null>>;
  loadSeqRef: RefObject<number>;
  tab: "preview" | "edit" | "changes" | "extracted" | "formulas" | "comments";
  setTextInexact: Dispatch<SetStateAction<boolean>>;
  blobUrl: string | null;
  setBlobUrl: Dispatch<SetStateAction<string | null>>;
};

function useArtifactContent({
  artifactId,
  detail,
  loadedText,
  setLoadedText,
  loadSeqRef,
  tab,
  setTextInexact,
  blobUrl,
  setBlobUrl,
}: UseArtifactContentOptions) {
  const loadedArtifact = detail?.artifact;
  const [failedContentId, setFailedContentId] = useState<string | null>(null);
  const [contentTry, setContentTry] = useState(0);
  const [contentLoading, setContentLoading] = useState(false);
  useEffect(() => {
    const art = loadedArtifact;
    if (!art || art.artifact_id !== artifactId) return;
    const m = effectiveRenderMode(art);
    if (m === "docx" || m === "xlsx" || m === "pptx" || m === "pdf") return;
    const isBinaryPreview = m === "image";
    if (isBinaryPreview && tab !== "preview") return;
    if (!isBinaryPreview && tab === "extracted") return;
    if (
      art.inline_content != null &&
      ["chart", "diagram", "mermaid", "html", "svg", "markdown", "csv", "json", "text"].includes(m)
    ) {
      return;
    }
    if (
      !["chart", "diagram", "mermaid", "html", "svg", "markdown", "csv", "json", "text", "image"].includes(m)
    ) {
      return;
    }
    if (isBinaryPreview ? blobUrl : loadedText !== null) return;

    const seq = loadSeqRef.current;
    let wanted = true;
    const current = () => wanted && loadSeqRef.current === seq;
    setContentLoading(true);
    setFailedContentId(null);
    void (async () => {
      try {
        const { bytes, contentType } = await api.artifactBytes(art.artifact_id);
        if (!current()) return;
        if (isBinaryPreview) {
          const mime = art.mime_type || contentType || "image/png";
          setBlobUrl(URL.createObjectURL(new Blob([bytes], { type: mime })));
        } else {
          try {
            setLoadedText(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
          } catch {
            setLoadedText(new TextDecoder("utf-8").decode(bytes));
            setTextInexact(true);
          }
        }
      } catch (err) {
        if (!current()) return;
        setFailedContentId(art.artifact_id);
        toast.error((err as Error).message || "Could not load file preview.");
      } finally {
        if (current()) setContentLoading(false);
      }
    })();

    return () => {
      wanted = false;
      setContentLoading(false);
    };
  }, [artifactId, loadedArtifact, tab, blobUrl, loadedText, contentTry]);
  useEffect(() => {
    if (!blobUrl) return;
    return () => URL.revokeObjectURL(blobUrl);
  }, [blobUrl]);
  return { failedContentId, setContentTry, contentLoading };
}

type UseVersionSwitchingOptions = {
  artifactId: string;
  onSelectArtifact: (artifactId: string) => void;
  ifDocDiscardable: (proceed: () => void) => void;
  tab: "preview" | "edit" | "changes" | "extracted" | "formulas" | "comments";
  setTab: Dispatch<SetStateAction<"preview" | "edit" | "changes" | "extracted" | "formulas" | "comments">>;
  officeAlive: boolean;
  setOfficeAlive: Dispatch<SetStateAction<boolean>>;
  directEditorAlive: boolean;
  setDirectEditorAlive: Dispatch<SetStateAction<boolean>>;
  setPendingAnchor: Dispatch<SetStateAction<ReviewAnchor | null>>;
  artifact: (Artifact & { space_id: string; epoch: number; label_ids: number[] }) | undefined;
  versions: ArtifactVersion[];
  isOffice: boolean;
  canDirectEdit: boolean;
};

function useVersionSwitching({
  artifactId,
  onSelectArtifact,
  ifDocDiscardable,
  tab,
  setTab,
  officeAlive,
  setOfficeAlive,
  directEditorAlive,
  setDirectEditorAlive,
  setPendingAnchor,
  artifact,
  versions,
  isOffice,
  canDirectEdit,
}: UseVersionSwitchingOptions) {
  const prevVersion = useMemo(() => {
    if (!artifact || versions.length < 2) return undefined;
    const sorted = [...versions].sort((a, b) => a.version - b.version);
    const idx = sorted.findIndex((v) => v.artifact_id === artifact.artifact_id);
    return idx > 0 ? sorted[idx - 1] : undefined;
  }, [artifact, versions]);
  const handleSwitchTab = useCallback(
    (next: typeof tab, then?: () => void) => {
      if (next === tab) {
        then?.();
        return;
      }
      if (next === "comments") {
        if (isOffice && tab === "preview") setOfficeAlive(true);
        if (canDirectEdit && tab === "edit") setDirectEditorAlive(true);
        setTab("comments");
        then?.();
        return;
      }
      const leavesOffice = isOffice && (tab === "preview" || officeAlive) && next !== "preview";
      const leavesEditor = canDirectEdit && (tab === "edit" || directEditorAlive) && next !== "edit";
      const go = () => {
        if (leavesOffice) setOfficeAlive(false);
        if (leavesEditor) setDirectEditorAlive(false);
        if (next === "preview" && isOffice) setOfficeAlive(true);
        if (next === "edit" && canDirectEdit) setDirectEditorAlive(true);
        setTab(next);
        then?.();
      };
      if (leavesOffice || leavesEditor) ifDocDiscardable(go);
      else go();
    },
    [tab, isOffice, canDirectEdit, officeAlive, directEditorAlive, ifDocDiscardable],
  );
  const handleSwitchVersion = (nextId: string) => {
    if (nextId === artifactId) return;
    ifDocDiscardable(() => {
      setOfficeAlive(false);
      setDirectEditorAlive(false);
      onSelectArtifact(nextId);
    });
  };
  const handleRequestComment = useCallback(
    (anchor: ReviewAnchor) => {
      setPendingAnchor(anchor);
      handleSwitchTab("comments");
    },
    [handleSwitchTab],
  );
  return { prevVersion, handleSwitchTab, handleSwitchVersion, handleRequestComment };
}

type UseCommentMarksOptions = {
  canInBrowserEditing: boolean;
  canDocReview: boolean;
  canVerification: boolean;
  tab: "preview" | "edit" | "changes" | "extracted" | "formulas" | "comments";
  setTab: Dispatch<SetStateAction<"preview" | "edit" | "changes" | "extracted" | "formulas" | "comments">>;
  setDirectEditorAlive: Dispatch<SetStateAction<boolean>>;
  setSelectedCommentId: Dispatch<SetStateAction<string | null>>;
  setFocusAnchor: Dispatch<SetStateAction<ReviewAnchor | null>>;
  handleSwitchTab: (
    next: "preview" | "edit" | "changes" | "extracted" | "formulas" | "comments",
    then?: () => void,
  ) => void;
};

function useCommentMarks({
  canInBrowserEditing,
  canDocReview,
  canVerification,
  tab,
  setTab,
  setDirectEditorAlive,
  setSelectedCommentId,
  setFocusAnchor,
  handleSwitchTab,
}: UseCommentMarksOptions) {
  const handleClickCommentMark = useCallback(
    (commentId: string) => {
      if (!canDocReview) return;
      setSelectedCommentId(commentId);
      handleSwitchTab("comments");
    },
    [canDocReview, handleSwitchTab],
  );
  useEffect(() => {
    if (tab === "edit" && !canInBrowserEditing) {
      setDirectEditorAlive(false);
      setTab("preview");
    } else if ((tab === "changes" || tab === "comments") && !canDocReview) {
      setTab("preview");
    } else if (tab === "formulas" && !canVerification) {
      setTab("preview");
    }
  }, [tab, canInBrowserEditing, canDocReview, canVerification]);
  const handleSelectComment = useCallback(
    (comment: ArtifactComment) => {
      setSelectedCommentId(comment.comment_id);
      if (comment.anchor && Object.keys(comment.anchor).length > 0) {
        const anchor = comment.anchor;
        handleSwitchTab("preview", () => setFocusAnchor({ ...anchor }));
      }
    },
    [handleSwitchTab],
  );
  return { handleClickCommentMark, handleSelectComment };
}

type UseRevisionRequestOptions = {
  spaceId: string;
  artifactId: string;
  onRevised: ((ev: { task_id: string }) => void) | undefined;
  selectedDiagramElements: SelectedDiagramElement[];
  embeddedDiagramRef: RefObject<EmbeddedDiagramPanelHandle | null>;
  tab: "preview" | "edit" | "changes" | "extracted" | "formulas" | "comments";
  artifact: (Artifact & { space_id: string; epoch: number; label_ids: number[] }) | undefined;
  openComments: ArtifactComment[];
  mode: string;
  setReviseOpen: Dispatch<SetStateAction<boolean>>;
  revisePrompt: string;
  setRevisePrompt: Dispatch<SetStateAction<string>>;
  reviseRole: ReviewRole;
  includeComments: boolean;
};

function useRevisionRequest({
  spaceId,
  artifactId,
  onRevised,
  selectedDiagramElements,
  embeddedDiagramRef,
  tab,
  artifact,
  openComments,
  mode,
  setReviseOpen,
  revisePrompt,
  setRevisePrompt,
  reviseRole,
  includeComments,
}: UseRevisionRequestOptions) {
  const [revising, setRevising] = useState(false);
  const [scopeDiagramSelection, setScopeDiagramSelection] = useState(true);
  const submitRevision = async (instructionOverride?: string) => {
    const rawInstruction = (instructionOverride ?? revisePrompt).trim();
    if (!rawInstruction || revising) return;
    const liveSelected =
      mode === "diagram"
        ? (embeddedDiagramRef.current?.getSelectedElements() ?? selectedDiagramElements)
        : [];
    const chosen =
      mode === "diagram" && scopeDiagramSelection && liveSelected.length > 0
        ? liveSelected.slice(0, 50)
        : undefined;
    setRevising(true);
    try {
      const res = await api.reviseArtifactWithAgent(spaceId, artifactId, {
        instruction: rawInstruction,
        role: reviseRole,
        include_open_comments: includeComments && openComments.length > 0,
        ...(chosen ? { selected_elements: chosen } : {}),
      });
      setRevisePrompt("");
      setReviseOpen(false);
      toast.success("Revision started");
      onRevised?.(res);
    } catch (err) {
      toast.error((err as Error).message || "Could not start revision");
    } finally {
      setRevising(false);
    }
  };
  const mermaidRef = useRef<MermaidDiagramHandle>(null);
  const handleDownloadVisual = async (fmt: "png" | "jpeg") => {
    if (!artifact) return;
    if (tab !== "preview") {
      toast.info("Switch to Preview to export this diagram as an image.");
      return;
    }
    const baseSlug =
      (artifact.title || artifact.name || "diagram")
        .replace(/\.[^.]+$/, "")
        .toLowerCase()
        .replace(/[^a-z0-9._-]+/g, "-")
        .replace(/^-|-$/g, "") || "diagram";
    const ext = fmt === "jpeg" ? "jpg" : "png";
    try {
      const blob =
        mode === "diagram"
          ? fmt === "jpeg"
            ? await embeddedDiagramRef.current?.exportJpegBlob()
            : await embeddedDiagramRef.current?.exportPngBlob()
          : fmt === "jpeg"
            ? await mermaidRef.current?.exportJpegBlob()
            : await mermaidRef.current?.exportPngBlob();
      if (!blob) {
        toast.error("Diagram preview is not ready to export yet.");
        return;
      }
      triggerBlobDownload(blob, `${baseSlug}.${ext}`);
    } catch (err) {
      toast.error((err as Error).message || `Could not export ${fmt.toUpperCase()}.`);
    }
  };
  return {
    revising,
    scopeDiagramSelection,
    setScopeDiagramSelection,
    submitRevision,
    mermaidRef,
    handleDownloadVisual,
  };
}

type DrawerResizerProps = {
  drawerSize: ReturnType<typeof useDrawerSize>;
  toggleExpand: () => void;
};

function DrawerResizer({ drawerSize, toggleExpand }: DrawerResizerProps) {
  const { drawerWidth, maxDrawerWidth, persistWidth, startResize } = drawerSize;

  return (
    <div
      className="aside-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize document viewer"
      aria-valuemin={MIN_WIDTH}
      aria-valuemax={maxDrawerWidth}
      aria-valuenow={drawerWidth}
      tabIndex={0}
      onPointerDown={startResize}
      onDoubleClick={toggleExpand}
      onKeyDown={(e) => {
        if (e.key === "Home" || e.key === "End") {
          e.preventDefault();
          persistWidth(e.key === "End" ? maxDrawerWidth : MIN_WIDTH);
          return;
        }
        const step = e.key === "ArrowLeft" ? 20 : e.key === "ArrowRight" ? -20 : 0;
        if (!step) return;
        e.preventDefault();
        persistWidth(drawerWidth + step);
      }}
      title="Drag to resize, double-click for full width"
    />
  );
}

type ArtifactHeadProps = {
  full: boolean;
  setFull: Dispatch<SetStateAction<boolean>>;
  requestClose: () => void;
  artifact: (Artifact & { space_id: string; epoch: number; label_ids: number[] }) | undefined;
  mode: string;
};

function ArtifactHead({ full, setFull, requestClose, artifact, mode }: ArtifactHeadProps) {
  return (
    <div className="artifact-head">
      <div style={{ minWidth: 0, flex: 1, overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
          <FileText size={14} className="text-muted-foreground shrink-0" />
          <strong
            style={{
              fontSize: 13.5,
              minWidth: 0,
              flex: "0 1 auto",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
            title={artifact?.title || artifact?.name}
          >
            {artifact?.title || artifact?.name || "Loading document…"}
          </strong>
        </div>
        {artifact && (
          <div className="lbl truncate" style={{ marginTop: 2 }} title={artifact.name}>
            {mode.toUpperCase()}
            {(artifact.version ?? 1) > 1 ? ` · v${artifact.version}` : ""}
            {artifact.size_bytes ? ` · ${formatBytes(artifact.size_bytes)}` : ""}
            {artifact.created_at ? (
              <span className="max-sm:hidden"> · {dateTime(artifact.created_at)}</span>
            ) : null}
          </div>
        )}
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
        <Button
          size="icon"
          variant="ghost"
          className={cn(!full && "hide-sm")}
          title={full ? "Collapse view (Esc)" : "Expand view"}
          aria-label={full ? "Collapse view" : "Expand view"}
          onClick={() => setFull((v) => !v)}
        >
          {full ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
        </Button>
        <Button
          size="icon"
          variant="ghost"
          title="Close viewer (Esc)"
          aria-label="Close artifact drawer"
          onClick={requestClose}
        >
          <X size={15} />
        </Button>
      </div>
    </div>
  );
}

type ArtifactTabsProps = {
  canDocReview: boolean;
  canVerification: boolean;
  tab: "preview" | "edit" | "changes" | "extracted" | "formulas" | "comments";
  trackedChanges: TrackedChange[];
  artifact: Artifact & { space_id: string; epoch: number; label_ids: number[] };
  versions: ArtifactVersion[];
  chunks: ChunkRow[];
  openComments: ArtifactComment[];
  mode: string;
  canDirectEdit: boolean;
  handleSwitchTab: (
    next: "preview" | "edit" | "changes" | "extracted" | "formulas" | "comments",
    then?: () => void,
  ) => void;
  handleSwitchVersion: (nextId: string) => void;
};

function ArtifactTabs({
  canDocReview,
  canVerification,
  tab,
  trackedChanges,
  artifact,
  versions,
  chunks,
  openComments,
  mode,
  canDirectEdit,
  handleSwitchTab,
  handleSwitchVersion,
}: ArtifactTabsProps) {
  return (
    <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:flex-initial sm:flex-wrap">
      <div className="tab-strip compact max-sm:flex-initial max-sm:shrink max-sm:min-w-0">
        <button
          type="button"
          className={cn(tab === "preview" && "on")}
          onClick={() => handleSwitchTab("preview")}
        >
          Preview
        </button>
        {canDirectEdit && (
          <button
            type="button"
            className={cn(tab === "edit" && "on")}
            onClick={() => handleSwitchTab("edit")}
            data-testid="artifact-edit-tab"
          >
            <Pencil size={12} />
            Edit
          </button>
        )}
        {canDocReview && mode === "docx" && trackedChanges.length > 0 && (
          <button
            type="button"
            className={cn(tab === "changes" && "on")}
            onClick={() => handleSwitchTab("changes")}
            data-testid="artifact-tracked-tab"
          >
            <FileDiff size={12} />
            Tracked ({trackedChanges.length})
          </button>
        )}
        {(chunks.length > 0 || Boolean(artifact.uploaded_by)) && (
          <button
            type="button"
            className={cn(tab === "extracted" && "on")}
            aria-label="Extracted text"
            onClick={() => handleSwitchTab("extracted")}
          >
            <span>
              Extracted<span className="max-sm:hidden"> text</span>
            </span>
          </button>
        )}
        {canVerification && mode === "xlsx" && (
          <button
            type="button"
            className={cn(tab === "formulas" && "on")}
            onClick={() => handleSwitchTab("formulas")}
          >
            Formula check
          </button>
        )}
        {canDocReview && (
          <button
            type="button"
            className={cn(tab === "comments" && "on")}
            onClick={() => handleSwitchTab("comments")}
            data-testid="artifact-comments-tab"
          >
            Comments
            {openComments.length > 0 && <span className="seg-count">{openComments.length}</span>}
          </button>
        )}
      </div>

      {versions.length > 1 && (
        <select
          aria-label="Select document version"
          className="version-select shrink-0 max-sm:w-[68px]"
          value={artifact.artifact_id}
          onChange={(e) => handleSwitchVersion(e.target.value)}
        >
          {[...versions]
            .sort((a, b) => b.version - a.version)
            .map((v) => (
              <option key={v.artifact_id} value={v.artifact_id}>
                v{v.version} · {dateTime(v.created_at)}
              </option>
            ))}
        </select>
      )}
    </div>
  );
}

type ArtifactActionsProps = {
  onCompareVersions: ((pair: { leftId: string; rightId: string }) => void) | undefined;
  onLineage: ((artifactId: string) => void) | undefined;
  closed: boolean;
  canDiagrams: boolean;
  canDocReview: boolean;
  selectedDiagramElements: SelectedDiagramElement[];
  artifact: Artifact & { space_id: string; epoch: number; label_ids: number[] };
  mode: string;
  prevVersion: ArtifactVersion | undefined;
  reviseOpen: boolean;
  setReviseOpen: Dispatch<SetStateAction<boolean>>;
  handleDownloadVisual: (fmt: "png" | "jpeg") => Promise<void>;
};

function ArtifactActions({
  onCompareVersions,
  onLineage,
  closed,
  canDiagrams,
  canDocReview,
  selectedDiagramElements,
  artifact,
  mode,
  prevVersion,
  reviseOpen,
  setReviseOpen,
  handleDownloadVisual,
}: ArtifactActionsProps) {
  return (
    <div className="flex flex-none items-center gap-1 sm:flex-wrap sm:gap-1.5">
      {!closed && (
        <>
          {(mode === "diagram" ? canDiagrams : canDocReview) && (
            <Button
              size="sm"
              variant={
                reviseOpen || (mode === "diagram" && selectedDiagramElements.length > 0)
                  ? "accent"
                  : "outline"
              }
              className="max-sm:h-7 max-sm:w-7 max-sm:px-0"
              aria-label={
                mode === "diagram" && selectedDiagramElements.length > 0
                  ? `Revise with agent (${selectedDiagramElements.length} selected)`
                  : "Revise with agent"
              }
              title="Revise with agent"
              onClick={() => setReviseOpen((o) => !o)}
            >
              <Sparkles size={13} className="hidden max-sm:inline" />
              <span className="max-sm:hidden">
                {mode === "diagram" && selectedDiagramElements.length > 0
                  ? `Revise with agent (${selectedDiagramElements.length} selected)`
                  : "Revise with agent"}
              </span>
            </Button>
          )}
          <ArtifactActionSlots artifact={artifact} />
        </>
      )}
      <Menu label="More for this file" align="end" triggerClassName="head-icon-btn">
        {mode === "diagram" || mode === "mermaid" ? (
          <>
            <MenuItem icon={<Download size={14} />} onClick={() => void handleDownloadVisual("png")}>
              Download PNG (.png)
            </MenuItem>
            <MenuItem icon={<Download size={14} />} onClick={() => void handleDownloadVisual("jpeg")}>
              Download JPEG (.jpg)
            </MenuItem>
            <MenuItem icon={<Download size={14} />} onClick={() => void api.download(artifact)}>
              Download raw ({mode === "diagram" ? ".excalidraw" : ".mmd"})
            </MenuItem>
          </>
        ) : (
          <MenuItem icon={<Download size={14} />} onClick={() => void api.download(artifact)}>
            Download
          </MenuItem>
        )}
        {prevVersion && onCompareVersions && (
          <MenuItem
            icon={<GitCompare size={14} />}
            onClick={() =>
              onCompareVersions({
                leftId: prevVersion.artifact_id,
                rightId: artifact.artifact_id,
              })
            }
          >
            Compare with v{prevVersion.version}
          </MenuItem>
        )}
        {onLineage && (
          <MenuItem icon={<GitFork size={14} />} onClick={() => onLineage(artifact.artifact_id)}>
            See how it was made
          </MenuItem>
        )}
      </Menu>
    </div>
  );
}

type ArtifactRevisePanelProps = {
  selectedDiagramElements: SelectedDiagramElement[];
  openComments: ArtifactComment[];
  mode: string;
  revisePrompt: string;
  setRevisePrompt: Dispatch<SetStateAction<string>>;
  reviseRole: ReviewRole;
  setReviseRole: Dispatch<SetStateAction<ReviewRole>>;
  includeComments: boolean;
  setIncludeComments: Dispatch<SetStateAction<boolean>>;
  revisionRequest: ReturnType<typeof useRevisionRequest>;
};

function ArtifactRevisePanel({
  selectedDiagramElements,
  openComments,
  mode,
  revisePrompt,
  setRevisePrompt,
  reviseRole,
  setReviseRole,
  includeComments,
  setIncludeComments,
  revisionRequest,
}: ArtifactRevisePanelProps) {
  const { revising, scopeDiagramSelection, setScopeDiagramSelection, submitRevision } = revisionRequest;

  return (
    <div className="artifact-revise-panel">
      <div className="artifact-quick-chips">
        {QUICK_REVISIONS.map((q) => (
          <button
            key={q.label}
            type="button"
            className="chip"
            disabled={revising}
            onClick={() => setRevisePrompt(q.prompt)}
          >
            <Sparkles size={11} />
            {q.label}
          </button>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitRevision();
        }}
        style={{ display: "flex", flexDirection: "column", gap: 8 }}
      >
        <textarea
          rows={2}
          value={revisePrompt}
          onChange={(e) => setRevisePrompt(e.target.value)}
          placeholder="Tell the agent how to revise this document (creates a new version)…"
          className="review-textarea"
        />
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <label className="lbl" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
              Mode:
              <ModeSelect value={reviseRole} onChange={setReviseRole} className="version-select" />
            </label>
            {mode === "diagram" && selectedDiagramElements.length > 0 && (
              <label className="lbl" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                <input
                  type="checkbox"
                  checked={scopeDiagramSelection}
                  onChange={(e) => setScopeDiagramSelection(e.target.checked)}
                />
                Focus on {selectedDiagramElements.length} selected element
                {selectedDiagramElements.length === 1 ? "" : "s"}
              </label>
            )}
            {openComments.length > 0 && (
              <label className="lbl" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                <input
                  type="checkbox"
                  checked={includeComments}
                  onChange={(e) => setIncludeComments(e.target.checked)}
                />
                Address {openComments.length} open comment{openComments.length === 1 ? "" : "s"}
              </label>
            )}
          </div>
          <Button type="submit" size="sm" variant="accent" disabled={!revisePrompt.trim() || revising}>
            {revising ? "Starting…" : "Run revision"}
          </Button>
        </div>
      </form>
    </div>
  );
}

type OfficePreviewPaneProps = {
  spaceId: string;
  onSelectArtifact: (artifactId: string) => void;
  onVersionSaved: ((created: Artifact) => void) | undefined;
  officeRef: RefObject<OfficeViewerHandle | null>;
  tab: "preview" | "comments";
  setOfficeAlive: Dispatch<SetStateAction<boolean>>;
  blocks: DocumentBlock[];
  focusAnchor: ReviewAnchor | null;
  artifact: Artifact & { space_id: string; epoch: number; label_ids: number[] };
  comments: ArtifactComment[];
  mode: "docx" | "xlsx" | "pptx";
  handleSwitchVersion: (nextId: string) => void;
  onRequestComment: ((anchor: ReviewAnchor) => void) | undefined;
  handleClickCommentMark: (commentId: string) => void;
};

function OfficePreviewPane({
  spaceId,
  onSelectArtifact,
  onVersionSaved,
  officeRef,
  tab,
  setOfficeAlive,
  blocks,
  focusAnchor,
  artifact,
  comments,
  mode,
  handleSwitchVersion,
  onRequestComment,
  handleClickCommentMark,
}: OfficePreviewPaneProps) {
  return (
    <div
      style={
        tab === "preview"
          ? { display: "flex", flexDirection: "column", flex: 1, minHeight: 0, height: "100%" }
          : { display: "none" }
      }
    >
      <OfficeViewer
        ref={officeRef}
        spaceId={spaceId}
        artifactId={artifact.artifact_id}
        fileName={artifact.name}
        kind={mode as OfficeKind}
        version={artifact.version ?? 1}
        comments={comments}
        blocks={blocks}
        focusAnchor={focusAnchor}
        onSaved={(created) => {
          invalidateArtifactDetail(artifact.artifact_id);
          invalidateArtifactDetail(created.artifact_id);
          setOfficeAlive(false);
          toast.success(`Saved ${created.name} as v${created.version ?? ""}`);
          onVersionSaved?.(created);
          onSelectArtifact(created.artifact_id);
        }}
        onOpenVersion={handleSwitchVersion}
        onRequestComment={onRequestComment}
        onClickCommentMark={handleClickCommentMark}
      />
    </div>
  );
}

type ArtifactDiagramPanelProps = {
  onVersionSaved: ((created: Artifact) => void) | undefined;
  closed: boolean;
  textContent: string;
  setSelectedDiagramElements: Dispatch<SetStateAction<SelectedDiagramElement[]>>;
  embeddedDiagramRef: RefObject<EmbeddedDiagramPanelHandle | null>;
  artifact: Artifact & { space_id: string; epoch: number; label_ids: number[] };
  versions: ArtifactVersion[];
  handleSwitchVersion: (nextId: string) => void;
  setScopeDiagramSelection: Dispatch<SetStateAction<boolean>>;
};

function ArtifactDiagramPanel({
  onVersionSaved,
  closed,
  textContent,
  setSelectedDiagramElements,
  embeddedDiagramRef,
  artifact,
  versions,
  handleSwitchVersion,
  setScopeDiagramSelection,
}: ArtifactDiagramPanelProps) {
  return (
    <EmbeddedDiagramPanel
      ref={embeddedDiagramRef}
      artifact={artifact}
      content={textContent}
      isLatest={
        versions.length === 0 ||
        artifact.artifact_id === [...versions].sort((a, b) => b.version - a.version)[0]?.artifact_id
      }
      readOnly={closed}
      onSaved={(created) => {
        invalidateArtifactDetail(artifact.artifact_id);
        invalidateArtifactDetail(created.artifact_id);
        onVersionSaved?.(created);
      }}
      onSelectVersion={handleSwitchVersion}
      onSelectionChange={(els) => {
        setSelectedDiagramElements(els);
        if (els.length > 0) setScopeDiagramSelection(true);
      }}
    />
  );
}

type MermaidPreviewProps = {
  canInlineVisuals: boolean;
  textContent: string;
  artifact: Artifact & { space_id: string; epoch: number; label_ids: number[] };
  mermaidRef: RefObject<MermaidDiagramHandle | null>;
};

function MermaidPreview({ canInlineVisuals, textContent, artifact, mermaidRef }: MermaidPreviewProps) {
  return (
    <div style={{ padding: 14 }}>
      {canInlineVisuals ? (
        <RenderErrorBoundary
          resetKey={`${artifact.artifact_id}:${textContent.length}`}
          fallback={
            <pre className="sandbox-source">
              <code>{textContent}</code>
            </pre>
          }
        >
          <MermaidDiagram ref={mermaidRef} code={textContent} title={artifact.title || artifact.name} />
        </RenderErrorBoundary>
      ) : (
        <pre className="sandbox-source">
          <code>{textContent}</code>
        </pre>
      )}
    </div>
  );
}

type HtmlPreviewProps = {
  canInlineVisuals: boolean;
  textContent: string;
  focusAnchor: ReviewAnchor | null;
  artifact: Artifact & { space_id: string; epoch: number; label_ids: number[] };
  comments: ArtifactComment[];
  mode: "html" | "svg";
  onRequestComment: ((anchor: ReviewAnchor) => void) | undefined;
  handleClickCommentMark: (commentId: string) => void;
};

function HtmlPreview({
  canInlineVisuals,
  textContent,
  focusAnchor,
  artifact,
  comments,
  mode,
  onRequestComment,
  handleClickCommentMark,
}: HtmlPreviewProps) {
  return (
    <div style={{ padding: 12, height: "100%" }}>
      {canInlineVisuals ? (
        <SandboxedArtifactFrame
          content={textContent}
          mode={mode === "svg" ? "svg" : "html"}
          title={artifact.title || artifact.name}
          comments={comments}
          focusAnchor={focusAnchor}
          onRequestComment={onRequestComment}
          onClickCommentMark={handleClickCommentMark}
        />
      ) : (
        <pre className="mono">{textContent}</pre>
      )}
    </div>
  );
}

type ImagePreviewProps = {
  blobUrl: string;
  artifact: Artifact & { space_id: string; epoch: number; label_ids: number[] };
};

function ImagePreview({ blobUrl, artifact }: ImagePreviewProps) {
  return (
    <div
      style={{
        padding: 16,
        display: "flex",
        justifyContent: "center",
        alignItems: "flex-start",
      }}
    >
      <img
        src={blobUrl}
        alt={artifact.title || artifact.name}
        style={{ maxWidth: "100%", borderRadius: 10, border: "1px solid var(--line)" }}
      />
    </div>
  );
}

type ExtractedTextPreviewProps = {
  artifact: Artifact & { space_id: string; epoch: number; label_ids: number[] };
  chunks: ChunkRow[];
};

function ExtractedTextPreview({ artifact, chunks }: ExtractedTextPreviewProps) {
  return (
    <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="safe-note">Showing extracted text passages for this {artifact.kind} file.</div>
      {chunks.map((c) => (
        <div key={c.chunk_id} className="cite-passage">
          <div className="lbl" style={{ marginBottom: 4 }}>
            {c.heading ? <b>{c.heading}</b> : `Section ${c.ord + 1}`}
            {c.page ? ` · Page ${c.page}` : ""}
          </div>
          <div style={{ whiteSpace: "pre-wrap", fontSize: 13 }}>{c.text}</div>
        </div>
      ))}
    </div>
  );
}

type DirectEditPaneProps = {
  spaceId: string;
  onSelectArtifact: (artifactId: string) => void;
  onShowDiffResult: ((diff: DiffResult) => void) | undefined;
  onVersionSaved: ((created: Artifact) => void) | undefined;
  textContent: string;
  directEditorRef: RefObject<DirectEditorHandle | null>;
  tab: "edit" | "comments";
  setTab: Dispatch<SetStateAction<"preview" | "edit" | "changes" | "extracted" | "formulas" | "comments">>;
  setDirectEditorAlive: Dispatch<SetStateAction<boolean>>;
  artifact: Artifact & { space_id: string; epoch: number; label_ids: number[] };
  mode: string;
  handleSwitchVersion: (nextId: string) => void;
};

function DirectEditPane({
  spaceId,
  onSelectArtifact,
  onShowDiffResult,
  onVersionSaved,
  textContent,
  directEditorRef,
  tab,
  setTab,
  setDirectEditorAlive,
  artifact,
  mode,
  handleSwitchVersion,
}: DirectEditPaneProps) {
  return (
    <div
      style={
        tab === "edit"
          ? { display: "flex", flexDirection: "column", flex: 1, minHeight: 0, height: "100%" }
          : { display: "none" }
      }
    >
      <DirectEditor
        ref={directEditorRef}
        spaceId={spaceId}
        artifact={artifact}
        mode={mode}
        initialContent={textContent}
        onSaved={(created) => {
          invalidateArtifactDetail(artifact.artifact_id);
          invalidateArtifactDetail(created.artifact_id);
          setDirectEditorAlive(false);
          onVersionSaved?.(created);
          onSelectArtifact(created.artifact_id);
          setTab("preview");
        }}
        onCancel={() => {
          setDirectEditorAlive(false);
          setTab("preview");
        }}
        onOpenVersion={handleSwitchVersion}
        onShowDiff={(diff) => onShowDiffResult?.(diff)}
      />
    </div>
  );
}

type UseDrawerContentOptions = {
  spaceId: string;
  artifactId: string;
  initialPage: number | null;
  initialOrd: number | null;
  initialFocusAnchor: ReviewAnchor | null;
  initialCommentId: string | null;
  initialReviewId: string | null;
  highlight: string | null;
  jump: number;
  canDocReview: boolean;
  setDetail: Dispatch<SetStateAction<ArtifactDetail | undefined>>;
  detailRef: RefObject<ArtifactDetail | undefined>;
  setLoadedText: Dispatch<SetStateAction<string | null>>;
  artifactReviews: ReturnType<typeof useArtifactReviews>;
  setFocusAnchor: Dispatch<SetStateAction<ReviewAnchor | null>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string | undefined>>;
  setTab: Dispatch<SetStateAction<"preview" | "edit" | "changes" | "extracted" | "formulas" | "comments">>;
  setOfficeAlive: Dispatch<SetStateAction<boolean>>;
  setDirectEditorAlive: Dispatch<SetStateAction<boolean>>;
  setTextInexact: Dispatch<SetStateAction<boolean>>;
  setBlobUrl: Dispatch<SetStateAction<string | null>>;
};

function useDrawerContent({
  spaceId,
  artifactId,
  initialPage,
  initialOrd,
  initialFocusAnchor,
  initialCommentId,
  initialReviewId,
  highlight,
  jump,
  canDocReview,
  setDetail,
  detailRef,
  setLoadedText,
  artifactReviews,
  setFocusAnchor,
  setLoading,
  setError,
  setTab,
  setOfficeAlive,
  setDirectEditorAlive,
  setTextInexact,
  setBlobUrl,
}: UseDrawerContentOptions) {
  const { loadSeqRef, setReviews, reviewsRef } = artifactReviews;

  const [blocks, setBlocks] = useState<DocumentBlock[]>([]);
  const [trackedChanges, setTrackedChanges] = useState<TrackedChange[]>([]);
  const [trackedLoading, setTrackedLoading] = useState(false);
  const [pendingAnchor, setPendingAnchor] = useState<ReviewAnchor | null>(null);
  const [selectedCommentId, setSelectedCommentId] = useState<string | null>(initialCommentId ?? null);
  useEffect(() => {
    if (!spaceId || !artifactId) return;
    const seq = ++loadSeqRef.current;

    setLoading(true);
    setError(undefined);
    setLoadedText(null);
    setTextInexact(false);
    setBlocks([]);
    setTrackedChanges([]);
    setPendingAnchor(null);
    setOfficeAlive(false);
    setDirectEditorAlive(false);
    setFocusAnchor(initialFocusAnchor ? { ...initialFocusAnchor } : null);
    setSelectedCommentId(initialCommentId ?? null);
    setBlobUrl(null);
    const initialTab =
      (initialCommentId || initialReviewId) && canDocReview
        ? "comments"
        : initialFocusAnchor
          ? "preview"
          : !highlight && ((initialPage && initialPage >= 1) || (initialOrd != null && initialOrd >= 0))
            ? "extracted"
            : "preview";
    setTab(initialTab);

    const knownFile = getCachedSpace(spaceId)?.files?.find((f) => f.artifact_id === artifactId);
    if (knownFile) {
      prefetchDocument(spaceId, artifactId, {
        kind: knownFile.render_mode || knownFile.kind,
        name: knownFile.name,
        sizeBytes: knownFile.size_bytes,
        prefetchBytes: initialTab === "preview",
      });
    }

    void (async () => {
      try {
        const d = await api.artifactDetail(spaceId, artifactId);
        if (loadSeqRef.current !== seq) return;
        setDetail(d);
        setLoading(false);

        const m = effectiveRenderMode(d.artifact);
        preloadViewerForMode(m);
        const hasExtracted = d.chunks.length > 0 || Boolean(d.artifact.uploaded_by);
        if (!initialCommentId && !initialReviewId) {
          focusInitialLocation({
            initialPage,
            initialOrd,
            initialFocusAnchor,
            highlight,
            setTab,
            setFocusAnchor,
            m,
            hasExtracted,
          });
        }
        if (canDocReview) {
          void reviewApi
            .listReviews(spaceId, artifactId)
            .then((rv) => {
              if (loadSeqRef.current !== seq) return;
              reviewsRef.current = rv;
              setReviews(rv);
            })
            .catch(() => undefined);
        }

        if (m === "docx" || m === "xlsx" || m === "pptx") {
          if (canDocReview) {
            void reviewApi
              .blocks(spaceId, artifactId)
              .then((res) => {
                if (loadSeqRef.current !== seq) return;
                setBlocks(res.blocks);
                if (m !== "docx" || !highlight || initialFocusAnchor || initialCommentId || initialReviewId)
                  return;
                const block = blockWithQuote(res.blocks, highlight);
                if (block) setFocusAnchor({ kind: "paragraph", ref: block.ref, quote: findable(highlight) });
                else showWordsInsteadRef.current(d.artifact);
              })
              .catch(() => {
                if (loadSeqRef.current === seq && m === "docx" && highlight)
                  showWordsInsteadRef.current(d.artifact);
              });
            if (m === "docx") {
              setTrackedLoading(true);
              void reviewApi
                .trackedChanges(spaceId, artifactId)
                .then((res) => {
                  if (loadSeqRef.current === seq) setTrackedChanges(res.changes);
                })
                .catch(() => undefined)
                .finally(() => {
                  if (loadSeqRef.current === seq) setTrackedLoading(false);
                });
            }
          } else if (m === "docx" && highlight) {
            showWordsInsteadRef.current(d.artifact);
          }
          return;
        }

        if (
          d.artifact.inline_content != null &&
          ["chart", "diagram", "mermaid", "html", "svg", "markdown", "csv", "json", "text"].includes(m)
        ) {
          setLoadedText(d.artifact.inline_content);
        }
      } catch (err) {
        if (loadSeqRef.current === seq) {
          setLoading(false);
          setError((err as Error).message || "You can't open this document.");
        }
      }
    })();
  }, [
    spaceId,
    artifactId,
    initialPage,
    initialOrd,
    initialFocusAnchor,
    initialCommentId,
    initialReviewId,
    highlight,
    jump,
  ]);
  const quoteMissedRef = useRef(-1);
  const showWordsInstead = (art: Artifact) => {
    if (quoteMissedRef.current === loadSeqRef.current) return;
    quoteMissedRef.current = loadSeqRef.current;
    if ((detailRef.current?.chunks.length ?? 0) > 0 || art.uploaded_by) setTab("extracted");
  };
  const showWordsInsteadRef = useRef(showWordsInstead);
  showWordsInsteadRef.current = showWordsInstead;
  return {
    blocks,
    trackedChanges,
    trackedLoading,
    pendingAnchor,
    setPendingAnchor,
    selectedCommentId,
    setSelectedCommentId,
    showWordsInstead,
  };
}

type ArtifactToolbarProps = {
  onCompareVersions: ((pair: { leftId: string; rightId: string }) => void) | undefined;
  onLineage: ((artifactId: string) => void) | undefined;
  closed: boolean;
  canDiagrams: boolean;
  canDocReview: boolean;
  canVerification: boolean;
  selectedDiagramElements: SelectedDiagramElement[];
  tab: "preview" | "edit" | "changes" | "extracted" | "formulas" | "comments";
  trackedChanges: TrackedChange[];
  artifact: Artifact & { space_id: string; epoch: number; label_ids: number[] };
  versions: ArtifactVersion[];
  chunks: ChunkRow[];
  openComments: ArtifactComment[];
  mode: string;
  canDirectEdit: boolean;
  versionSwitching: ReturnType<typeof useVersionSwitching>;
  reviseOpen: boolean;
  setReviseOpen: Dispatch<SetStateAction<boolean>>;
  handleDownloadVisual: (fmt: "png" | "jpeg") => Promise<void>;
};

function ArtifactToolbar({
  onCompareVersions,
  onLineage,
  closed,
  canDiagrams,
  canDocReview,
  canVerification,
  selectedDiagramElements,
  tab,
  trackedChanges,
  artifact,
  versions,
  chunks,
  openComments,
  mode,
  canDirectEdit,
  versionSwitching,
  reviseOpen,
  setReviseOpen,
  handleDownloadVisual,
}: ArtifactToolbarProps) {
  const { prevVersion, handleSwitchTab, handleSwitchVersion } = versionSwitching;

  return (
    <div className="artifact-toolbar max-sm:!flex-nowrap max-sm:!gap-1.5 max-sm:!px-2.5 max-sm:!py-1.5">
      <ArtifactTabs
        canDocReview={canDocReview}
        canVerification={canVerification}
        tab={tab}
        trackedChanges={trackedChanges}
        artifact={artifact}
        versions={versions}
        chunks={chunks}
        openComments={openComments}
        mode={mode}
        canDirectEdit={canDirectEdit}
        handleSwitchTab={handleSwitchTab}
        handleSwitchVersion={handleSwitchVersion}
      />

      <ArtifactActions
        onCompareVersions={onCompareVersions}
        onLineage={onLineage}
        closed={closed}
        canDiagrams={canDiagrams}
        canDocReview={canDocReview}
        selectedDiagramElements={selectedDiagramElements}
        artifact={artifact}
        mode={mode}
        prevVersion={prevVersion}
        reviseOpen={reviseOpen}
        setReviseOpen={setReviseOpen}
        handleDownloadVisual={handleDownloadVisual}
      />
    </div>
  );
}

type UseDrawerPreviewOptions = {
  spaceId: string;
  artifactId: string;
  initialPage: number | null;
  initialOrd: number | null;
  initialFocusAnchor: ReviewAnchor | null;
  initialCommentId: string | null;
  initialReviewId: string | null;
  highlight: string | null;
  jump: number;
  liveRefreshTick: number;
  canDocReview: boolean;
  detail: ArtifactDetail | undefined;
  setDetail: Dispatch<SetStateAction<ArtifactDetail | undefined>>;
  detailRef: RefObject<ArtifactDetail | undefined>;
  loadedText: string | null;
  setLoadedText: Dispatch<SetStateAction<string | null>>;
  artifactReviews: ReturnType<typeof useArtifactReviews>;
  refreshCommentsRef: RefObject<() => Promise<void>>;
  refreshReviewsRef: RefObject<() => Promise<void>>;
  setFocusAnchor: Dispatch<SetStateAction<ReviewAnchor | null>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string | undefined>>;
  tab: "preview" | "edit" | "changes" | "extracted" | "formulas" | "comments";
  setTab: Dispatch<SetStateAction<"preview" | "edit" | "changes" | "extracted" | "formulas" | "comments">>;
  setOfficeAlive: Dispatch<SetStateAction<boolean>>;
  setDirectEditorAlive: Dispatch<SetStateAction<boolean>>;
};

function useDrawerPreview({
  spaceId,
  artifactId,
  initialPage,
  initialOrd,
  initialFocusAnchor,
  initialCommentId,
  initialReviewId,
  highlight,
  jump,
  liveRefreshTick,
  canDocReview,
  detail,
  setDetail,
  detailRef,
  loadedText,
  setLoadedText,
  artifactReviews,
  refreshCommentsRef,
  refreshReviewsRef,
  setFocusAnchor,
  setLoading,
  setError,
  tab,
  setTab,
  setOfficeAlive,
  setDirectEditorAlive,
}: UseDrawerPreviewOptions) {
  const { loadSeqRef, refreshComments, reviews, refreshReviews } = artifactReviews;

  const [textInexact, setTextInexact] = useState(false);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const {
    blocks,
    trackedChanges,
    trackedLoading,
    pendingAnchor,
    setPendingAnchor,
    selectedCommentId,
    setSelectedCommentId,
    showWordsInstead,
  } = useDrawerContent({
    spaceId,
    artifactId,
    initialPage,
    initialOrd,
    initialFocusAnchor,
    initialCommentId,
    initialReviewId,
    highlight,
    jump,
    canDocReview,
    setDetail,
    detailRef,
    setLoadedText,
    artifactReviews,
    setFocusAnchor,
    setLoading,
    setError,
    setTab,
    setOfficeAlive,
    setDirectEditorAlive,
    setTextInexact,
    setBlobUrl,
  });
  const { failedContentId, setContentTry, contentLoading } = useArtifactContent({
    artifactId,
    detail,
    loadedText,
    setLoadedText,
    loadSeqRef,
    tab,
    setTextInexact,
    blobUrl,
    setBlobUrl,
  });
  useEffect(() => {
    if (liveRefreshTick === 0 || !detailRef.current) return;
    void refreshCommentsRef.current();
    void refreshReviewsRef.current();
  }, [liveRefreshTick]);
  const pollMs = reviews.some((r) => r.status === "running" || r.status === "applying")
    ? 2000
    : reviews.some((r) => r.status === "ready")
      ? 20_000
      : 0;
  useEffect(() => {
    if (!pollMs) return;
    return startVisibleInterval(() => {
      void refreshReviews();
      void refreshComments();
    }, pollMs);
  }, [pollMs, refreshReviews, refreshComments]);
  return {
    textInexact,
    blobUrl,
    blocks,
    trackedChanges,
    trackedLoading,
    pendingAnchor,
    setPendingAnchor,
    selectedCommentId,
    setSelectedCommentId,
    showWordsInstead,
    failedContentId,
    setContentTry,
    contentLoading,
  };
}

type ArtifactPreviewBodyProps = {
  spaceId: string;
  initialPage: number | null;
  highlight: string | null;
  onVersionSaved: ((created: Artifact) => void) | undefined;
  closed: boolean;
  canInlineVisuals: boolean;
  canDiagrams: boolean;
  textContent: string;
  setSelectedDiagramElements: Dispatch<SetStateAction<SelectedDiagramElement[]>>;
  embeddedDiagramRef: RefObject<EmbeddedDiagramPanelHandle | null>;
  focusAnchor: ReviewAnchor | null;
  drawerPreview: ReturnType<typeof useDrawerPreview>;
  artifact: Artifact & { space_id: string; epoch: number; label_ids: number[] };
  versions: ArtifactVersion[];
  chunks: ChunkRow[];
  comments: ArtifactComment[];
  mode: string;
  chartSpec: ChartSpec | undefined;
  handleSwitchVersion: (nextId: string) => void;
  onRequestComment: ((anchor: ReviewAnchor) => void) | undefined;
  handleClickCommentMark: (commentId: string) => void;
  setScopeDiagramSelection: Dispatch<SetStateAction<boolean>>;
  mermaidRef: RefObject<MermaidDiagramHandle | null>;
};

function ArtifactPreviewBody({
  spaceId,
  initialPage,
  highlight,
  onVersionSaved,
  closed,
  canInlineVisuals,
  canDiagrams,
  textContent,
  setSelectedDiagramElements,
  embeddedDiagramRef,
  focusAnchor,
  drawerPreview,
  artifact,
  versions,
  chunks,
  comments,
  mode,
  chartSpec,
  handleSwitchVersion,
  onRequestComment,
  handleClickCommentMark,
  setScopeDiagramSelection,
  mermaidRef,
}: ArtifactPreviewBodyProps) {
  const { blobUrl, selectedCommentId, showWordsInstead, contentLoading } = drawerPreview;

  return (
    <>
      {contentLoading ? (
        <div className="office-loading">
          <span className="dot running" />
          <span>Loading preview…</span>
        </div>
      ) : mode === "chart" ? (
        <div style={{ padding: 14 }}>
          {canInlineVisuals && chartSpec ? (
            <InlineChart
              spec={chartSpec}
              comments={comments}
              activeCommentId={selectedCommentId}
              onRequestComment={onRequestComment}
              onClickCommentMark={handleClickCommentMark}
            />
          ) : (
            <pre className="mono">{textContent}</pre>
          )}
        </div>
      ) : mode === "diagram" ? (
        canDiagrams ? (
          <ArtifactDiagramPanel
            onVersionSaved={onVersionSaved}
            closed={closed}
            textContent={textContent}
            setSelectedDiagramElements={setSelectedDiagramElements}
            embeddedDiagramRef={embeddedDiagramRef}
            artifact={artifact}
            versions={versions}
            handleSwitchVersion={handleSwitchVersion}
            setScopeDiagramSelection={setScopeDiagramSelection}
          />
        ) : (
          <pre className="mono" style={{ padding: 14 }}>
            {textContent}
          </pre>
        )
      ) : mode === "mermaid" ? (
        <MermaidPreview
          canInlineVisuals={canInlineVisuals}
          textContent={textContent}
          artifact={artifact}
          mermaidRef={mermaidRef}
        />
      ) : mode === "html" || mode === "svg" ? (
        <HtmlPreview
          canInlineVisuals={canInlineVisuals}
          textContent={textContent}
          focusAnchor={focusAnchor}
          artifact={artifact}
          comments={comments}
          mode={mode}
          onRequestComment={onRequestComment}
          handleClickCommentMark={handleClickCommentMark}
        />
      ) : mode === "markdown" || mode === "text" || mode === "json" || mode === "csv" ? (
        <TextReviewViewer
          mode={mode}
          content={textContent}
          comments={comments}
          selectedCommentId={selectedCommentId}
          focusAnchor={focusAnchor}
          highlight={mode === "markdown" && highlight ? findable(highlight) : highlight}
          onQuoteMissing={() => showWordsInstead(artifact)}
          onRequestComment={onRequestComment}
          onClickCommentMark={handleClickCommentMark}
        />
      ) : mode === "pdf" ? (
        <PdfReviewViewer
          blobUrl={api.artifactContentUrl(artifact.artifact_id)}
          spaceId={spaceId}
          artifactId={artifact.artifact_id}
          initialPage={initialPage}
          highlight={highlight && findable(highlight)}
          onQuoteMissing={() => showWordsInstead(artifact)}
          comments={comments}
          focusAnchor={focusAnchor}
          onRequestComment={onRequestComment}
          onClickCommentMark={handleClickCommentMark}
        />
      ) : mode === "image" && blobUrl ? (
        <ImagePreview blobUrl={blobUrl} artifact={artifact} />
      ) : chunks.length > 0 ? (
        <ExtractedTextPreview artifact={artifact} chunks={chunks} />
      ) : (
        <div style={{ padding: 24, textAlign: "center" }} className="lbl">
          Preview is not available for this file type. Use Download above to open it locally.
        </div>
      )}
    </>
  );
}

export const ArtifactDrawer = forwardRef<ArtifactDrawerHandle, ArtifactDrawerProps>(function ArtifactDrawer(
  {
    spaceId,
    me: meProp,
    artifactId,
    initialPage = null,
    initialOrd = null,
    initialFocusAnchor = null,
    initialCommentId = null,
    initialReviewId = null,
    highlight = null,
    jump = 0,
    people,
    modelPref,
    liveRefreshTick = 0,
    escapeDisabled = false,
    layout = "split",
    onClose,
    onSelectArtifact,
    onCompareVersions,
    onShowDiffResult,
    onRevised,
    onVersionSaved,
    onLineage,
    onFullChange,
  },
  ref,
) {
  const { me: ctxMe, closed: ctxClosed } = useSpace();
  const me = meProp || ctxMe;
  const [fetchedClosed, setFetchedClosed] = useState(false);
  const closed = Boolean(ctxClosed) || fetchedClosed;
  const roomContext = useMemo(() => ({ spaceId, me, closed }), [spaceId, me, closed]);
  const effectivePeople = useEffectivePeople(spaceId, people, setFetchedClosed);
  const canInlineVisuals = useFeature("inline_visuals");
  const canDiagrams = useFeature("diagrams");
  const canInBrowserEditing = useFeature("in_browser_editing");
  const canDocReview = useFeature("document_review");
  const canVerification = useFeature("verification");
  const [detail, setDetail] = useState<ArtifactDetail | undefined>(undefined);
  const detailRef = useRef<ArtifactDetail | undefined>(undefined);
  detailRef.current = detail;
  const [loadedText, setLoadedText] = useState<string | null>(null);
  const textContent = loadedText ?? "";
  const [selectedDiagramElements, setSelectedDiagramElements] = useState<SelectedDiagramElement[]>([]);
  useEffect(() => {
    setSelectedDiagramElements([]);
  }, [artifactId]);
  const { officeRef, directEditorRef, embeddedDiagramRef, ifDocDiscardable } = useDirtyGuards();
  useImperativeHandle(ref, () => ({ ifDiscardable: ifDocDiscardable }), [ifDocDiscardable]);
  const drawerSize = useDrawerSize(layout, onFullChange);
  const { drawerRef, computeBounds, drawerWidth, persistWidth, overlayMode, resizing, full, setFull } =
    drawerSize;
  const requestClose = useCallback(() => {
    ifDocDiscardable(onClose);
  }, [ifDocDiscardable, onClose]);
  const artifactReviews = useArtifactReviews({
    spaceId,
    artifactId,
    escapeDisabled,
    setDetail,
    requestClose,
  });
  const { refreshComments, reviews, refreshReviews } = artifactReviews;
  const refreshCommentsRef = useRef(refreshComments);
  refreshCommentsRef.current = refreshComments;
  const refreshReviewsRef = useRef(refreshReviews);
  refreshReviewsRef.current = refreshReviews;
  const [focusAnchor, setFocusAnchor] = useState<ReviewAnchor | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | undefined>(undefined);
  const [tab, setTab] = useState<"preview" | "edit" | "changes" | "extracted" | "formulas" | "comments">(
    "preview",
  );
  const [officeAlive, setOfficeAlive] = useState(false);
  const [directEditorAlive, setDirectEditorAlive] = useState(false);
  const drawerPreview = useDrawerPreview({
    spaceId,
    artifactId,
    initialPage,
    initialOrd,
    initialFocusAnchor,
    initialCommentId,
    initialReviewId,
    highlight,
    jump,
    liveRefreshTick,
    canDocReview,
    detail,
    setDetail,
    detailRef,
    loadedText,
    setLoadedText,
    artifactReviews,
    refreshCommentsRef,
    refreshReviewsRef,
    setFocusAnchor,
    setLoading,
    setError,
    tab,
    setTab,
    setOfficeAlive,
    setDirectEditorAlive,
  });
  const {
    textInexact,
    blocks,
    trackedChanges,
    trackedLoading,
    pendingAnchor,
    setPendingAnchor,
    selectedCommentId,
    setSelectedCommentId,
    failedContentId,
    setContentTry,
    contentLoading,
  } = drawerPreview;
  const artifact = detail?.artifact;
  const versions = detail?.versions ?? [];
  const chunks = detail?.chunks ?? [];
  const comments = detail?.comments ?? [];
  const openComments = useMemo(
    () => comments.filter((c) => c.status === "open" && !c.deleted_at),
    [comments],
  );
  const mode = effectiveRenderMode(artifact);
  const isOffice = mode === "docx" || mode === "xlsx" || mode === "pptx";
  const textFailed = mode !== "image" && failedContentId === artifactId;
  const canDirectEdit = canInBrowserEditing && DIRECT_EDIT_MODES.has(mode) && !contentLoading && !closed;
  const chartSpec: ChartSpec | undefined = useMemo(() => {
    if (mode !== "chart" || !textContent) return undefined;
    return parseChartSpec(textContent) ?? undefined;
  }, [mode, textContent]);
  const versionSwitching = useVersionSwitching({
    artifactId,
    onSelectArtifact,
    ifDocDiscardable,
    tab,
    setTab,
    officeAlive,
    setOfficeAlive,
    directEditorAlive,
    setDirectEditorAlive,
    setPendingAnchor,
    artifact,
    versions,
    isOffice,
    canDirectEdit,
  });
  const { handleSwitchTab, handleSwitchVersion, handleRequestComment } = versionSwitching;
  const onRequestComment = closed || !canDocReview ? undefined : handleRequestComment;
  const { handleClickCommentMark, handleSelectComment } = useCommentMarks({
    canInBrowserEditing,
    canDocReview,
    canVerification,
    tab,
    setTab,
    setDirectEditorAlive,
    setSelectedCommentId,
    setFocusAnchor,
    handleSwitchTab,
  });
  const [includeComments, setIncludeComments] = useState(true);
  const [reviseOpen, setReviseOpen] = useState(false);
  const [revisePrompt, setRevisePrompt] = useState("");
  const [reviseRole, setReviseRole] = useState<ReviewRole>("lead");
  const revisionRequest = useRevisionRequest({
    spaceId,
    artifactId,
    onRevised,
    selectedDiagramElements,
    embeddedDiagramRef,
    tab,
    artifact,
    openComments,
    mode,
    setReviseOpen,
    revisePrompt,
    setRevisePrompt,
    reviseRole,
    includeComments,
  });
  const { setScopeDiagramSelection, mermaidRef, handleDownloadVisual } = revisionRequest;
  const toggleExpand = () => {
    const { maxW } = computeBounds();
    const wide = Math.max(MIN_WIDTH, maxW);
    persistWidth(drawerWidth >= wide - 40 ? Math.min(DEFAULT_WIDTH, maxW) : wide);
  };
  return (
    <SpaceContext value={roomContext}>
      <aside
        ref={drawerRef}
        className={cn(
          "drawer artifact-drawer",
          overlayMode && layout !== "embedded" && "is-overlay",
          layout === "embedded" && "is-embedded",
          resizing && "sidebar-resizing",
          full && "is-full",
        )}
        data-testid="conclave-artifact-drawer"
        style={
          {
            "--art-drawer-w": `${drawerWidth}px`,
            "--artifact-w": `${drawerWidth}px`,
            width: layout === "embedded" ? "100%" : drawerWidth,
          } as React.CSSProperties
        }
        aria-label="Document workspace"
      >
        {layout !== "embedded" && <DrawerResizer drawerSize={drawerSize} toggleExpand={toggleExpand} />}

        {layout !== "embedded" && (
          <ArtifactHead
            full={full}
            setFull={setFull}
            requestClose={requestClose}
            artifact={artifact}
            mode={mode}
          />
        )}

        {artifact && (
          <ArtifactToolbar
            onCompareVersions={onCompareVersions}
            onLineage={onLineage}
            closed={closed}
            canDiagrams={canDiagrams}
            canDocReview={canDocReview}
            canVerification={canVerification}
            selectedDiagramElements={selectedDiagramElements}
            tab={tab}
            trackedChanges={trackedChanges}
            artifact={artifact}
            versions={versions}
            chunks={chunks}
            openComments={openComments}
            mode={mode}
            canDirectEdit={canDirectEdit}
            versionSwitching={versionSwitching}
            reviseOpen={reviseOpen}
            setReviseOpen={setReviseOpen}
            handleDownloadVisual={handleDownloadVisual}
          />
        )}

        {reviseOpen && !closed && artifact && (
          <ArtifactRevisePanel
            selectedDiagramElements={selectedDiagramElements}
            openComments={openComments}
            mode={mode}
            revisePrompt={revisePrompt}
            setRevisePrompt={setRevisePrompt}
            reviseRole={reviseRole}
            setReviseRole={setReviseRole}
            includeComments={includeComments}
            setIncludeComments={setIncludeComments}
            revisionRequest={revisionRequest}
          />
        )}

        <div className={cn("artifact-body", isOffice && tab === "preview" && "is-office")}>
          {loading && (
            <div className="office-loading">
              <span className="dot running" />
              <span>Loading document…</span>
            </div>
          )}
          {error && (
            <div className="alert-box" style={{ margin: 14 }}>
              {error}
            </div>
          )}

          {!loading &&
            !error &&
            artifact &&
            isOffice &&
            (tab === "preview" || (tab === "comments" && officeAlive)) && (
              <OfficePreviewPane
                spaceId={spaceId}
                onSelectArtifact={onSelectArtifact}
                onVersionSaved={onVersionSaved}
                officeRef={officeRef}
                tab={tab}
                setOfficeAlive={setOfficeAlive}
                blocks={blocks}
                focusAnchor={focusAnchor}
                artifact={artifact}
                comments={comments}
                mode={mode}
                handleSwitchVersion={handleSwitchVersion}
                onRequestComment={onRequestComment}
                handleClickCommentMark={handleClickCommentMark}
              />
            )}

          {!loading &&
            !error &&
            artifact &&
            (tab === "preview" || tab === "edit") &&
            !contentLoading &&
            textFailed && (
              <div className="alert-box" role="alert" style={{ margin: 14 }}>
                <div style={{ marginBottom: 8 }}>
                  This file's text could not be loaded, so it can't be shown or edited yet.
                </div>
                <Button size="sm" variant="outline" onClick={() => setContentTry((n) => n + 1)}>
                  Try again
                </Button>
              </div>
            )}
          {!loading && !error && artifact && tab === "edit" && textInexact && (
            <div className="alert-box" role="alert" style={{ margin: 14 }}>
              This file isn't valid UTF-8 text and can't be edited here. Save it as UTF-8 and upload it again
              to edit it.
            </div>
          )}
          {!loading && !error && artifact && tab === "edit" && contentLoading && (
            <div className="office-loading">
              <span className="dot running" />
              <span>Loading text…</span>
            </div>
          )}

          {!loading &&
            !error &&
            artifact &&
            tab === "preview" &&
            !isOffice &&
            (contentLoading || !textFailed) && (
              <ArtifactPreviewBody
                spaceId={spaceId}
                initialPage={initialPage}
                highlight={highlight}
                onVersionSaved={onVersionSaved}
                closed={closed}
                canInlineVisuals={canInlineVisuals}
                canDiagrams={canDiagrams}
                textContent={textContent}
                setSelectedDiagramElements={setSelectedDiagramElements}
                embeddedDiagramRef={embeddedDiagramRef}
                focusAnchor={focusAnchor}
                drawerPreview={drawerPreview}
                artifact={artifact}
                versions={versions}
                chunks={chunks}
                comments={comments}
                mode={mode}
                chartSpec={chartSpec}
                handleSwitchVersion={handleSwitchVersion}
                onRequestComment={onRequestComment}
                handleClickCommentMark={handleClickCommentMark}
                setScopeDiagramSelection={setScopeDiagramSelection}
                mermaidRef={mermaidRef}
              />
            )}

          {!loading &&
            !error &&
            artifact &&
            canDirectEdit &&
            loadedText !== null &&
            !textInexact &&
            (tab === "edit" || (tab === "comments" && directEditorAlive)) && (
              <DirectEditPane
                spaceId={spaceId}
                onSelectArtifact={onSelectArtifact}
                onShowDiffResult={onShowDiffResult}
                onVersionSaved={onVersionSaved}
                textContent={textContent}
                directEditorRef={directEditorRef}
                tab={tab}
                setTab={setTab}
                setDirectEditorAlive={setDirectEditorAlive}
                artifact={artifact}
                mode={mode}
                handleSwitchVersion={handleSwitchVersion}
              />
            )}

          {!loading && !error && artifact && canDocReview && tab === "changes" && mode === "docx" && (
            <TrackedChangesPanel
              spaceId={spaceId}
              artifactId={artifact.artifact_id}
              version={artifact.version ?? 1}
              changes={trackedChanges}
              loading={trackedLoading}
              onSettled={(created) => {
                onVersionSaved?.(created);
                onSelectArtifact(created.artifact_id);
                setTab("preview");
              }}
              onOpenVersion={handleSwitchVersion}
            />
          )}

          {!loading && !error && artifact && tab === "extracted" && (
            <ExtractedTextTab
              spaceId={spaceId}
              artifactId={artifact.artifact_id}
              mode={mode}
              initialPage={initialPage}
              initialOrd={initialOrd}
              highlight={highlight}
              fallbackChunks={chunks}
              onRequestComment={onRequestComment}
            />
          )}

          {!loading && !error && artifact && canVerification && tab === "formulas" && mode === "xlsx" && (
            <WorkbookCheckPanel
              artifactId={artifact.artifact_id}
              onJumpToCell={(sheet, cell) => {
                handleSwitchTab("preview", () =>
                  setFocusAnchor({
                    kind: "cell",
                    ...(sheet ? { sheet } : {}),
                    range: cell || "",
                  }),
                );
              }}
            />
          )}

          {!loading && !error && artifact && canDocReview && tab === "comments" && (
            <CommentsPanel
              spaceId={spaceId}
              me={me}
              artifact={artifact}
              mode={mode}
              versions={versions}
              comments={comments}
              reviews={reviews}
              people={effectivePeople}
              textContent={textContent}
              blocks={blocks}
              chartSpec={chartSpec}
              modelPref={modelPref}
              pendingAnchor={pendingAnchor}
              selectedCommentId={selectedCommentId}
              onClearPendingAnchor={() => setPendingAnchor(null)}
              onSelectComment={handleSelectComment}
              onCommentsChanged={() => void refreshComments()}
              onReviewsChanged={() => void refreshReviews()}
              onOpenVersion={handleSwitchVersion}
              onCompareVersions={onCompareVersions}
            />
          )}
        </div>
      </aside>
    </SpaceContext>
  );
});
