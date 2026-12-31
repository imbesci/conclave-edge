import {
  ArrowUpRight,
  CheckCircle2,
  Code2,
  FileText,
  GitCompare,
  Loader2,
  Plus,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import {
  type JSX,
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { startVisibleInterval } from "@/lib/visibility-poll";

import { modeLabel } from "@/lib/agent-modes";
import {
  api,
  type Approval,
  type Artifact,
  type ChannelBinding,
  type Message,
  type PresenceViewer,
  type RoomMemory,
  type SpaceDetail,
  type SpaceTaskSummary,
} from "@/lib/api";
import { confirmDialog } from "@/lib/confirm";
import { gridsApi, type RoomFileItem } from "@/lib/grids";
import { useFeature } from "@/lib/feature-flags";
import { isScenarioArtifact, navigateToScenario, type ScenarioHeadline } from "@/lib/scenarios";
import { cn, formatBytes } from "@/lib/utils";
import { schedulePrefetchDocument } from "@/lib/viewer-preload";
import { TemplatePickerModal } from "../scenarios/TemplatePickerModal";
import { Avatar, Badge, Button } from "../ui/primitives";
import { RoomVerificationSetting } from "../verification/RoomVerificationSetting";
import { ApprovalCard } from "./Feed";

const ASIDE_WIDTH_KEY = "conclave.asideWidth";

export type AsideTab = "overview" | "files" | "runs";

const ASIDE_TABS: AsideTab[] = ["overview", "files", "runs"];

function readAsideWidth(): number {
  try {
    const raw = Number(localStorage.getItem(ASIDE_WIDTH_KEY));
    if (Number.isFinite(raw) && raw >= 256 && raw <= 520) return raw;
  } catch {}
  return 304;
}

function runTitle(t: SpaceTaskSummary): string {
  const asked = (t.prompt ?? "").replace(/\s+/g, " ").trim();
  if (asked) return asked;
  const mode = modeLabel(t.agent_role);
  return mode === "Auto" ? "Agent run" : `${mode} run`;
}

function fileKind(name: string, kind: string): string {
  const ext = /\.([a-z0-9]{2,5})$/i.exec(name)?.[1];
  return ext ? ext.toUpperCase() : kind;
}

type SpaceAsideProps = {
  space: SpaceDetail;
  files: Artifact[];
  memories: RoomMemory[];
  focusNoteId?: string | null;
  tasks: SpaceTaskSummary[];
  approvals: Approval[];
  questions?: Message[];
  onShowMessage?: (messageId: string) => void;
  presence: PresenceViewer[];
  bindings: ChannelBinding[];
  mobileOpen?: boolean;
  tab?: AsideTab;
  onTabChange?: (tab: AsideTab) => void;
  onCloseMobile?: () => void;
  onOpenArtifact: (artifactId: string) => void;
  onCompareFiles: (leftId: string, rightId: string) => void;
  onAttachArtifactToSandbox: (artifact: Artifact) => void;
  onOpenTask: (taskId: string) => void;
  onUploadFiles: (files: FileList) => void;
  onOpenInvite: () => void;
  onMemoriesChanged: () => void;
  onDeleteMemory?: (memoryId: string) => Promise<void>;
  onRemoveScenario: (artifact: Artifact) => Promise<void>;
  onBindingsChanged: () => void;
  onApprovalsChanged: () => void;
};

type UseAsideTabKeysOptions = {
  memories: RoomMemory[];
  focusNoteId: string | null | undefined;
  setTab: (next: AsideTab) => void;
  tabRefs: RefObject<Record<AsideTab, HTMLButtonElement | null>>;
  asideScrollRef: RefObject<HTMLDivElement | null>;
  setHighlightedNoteId: Dispatch<SetStateAction<string | null>>;
};

function useAsideTabKeys({
  memories,
  focusNoteId,
  setTab,
  tabRefs,
  asideScrollRef,
  setHighlightedNoteId,
}: UseAsideTabKeysOptions) {
  useEffect(() => {
    if (!focusNoteId || !memories.some((m) => m.memory_id === focusNoteId)) return;
    setTab("overview");
    setHighlightedNoteId(focusNoteId);
    const raf = window.requestAnimationFrame(() => {
      const el = asideScrollRef.current?.querySelector<HTMLElement>(
        `[data-note-id="${CSS.escape(focusNoteId)}"]`,
      );
      el?.scrollIntoView({ block: "center" });
    });
    const timer = window.setTimeout(() => setHighlightedNoteId(null), 3500);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [focusNoteId, memories, setTab]);

  const handleTabKeyDown = (e: React.KeyboardEvent, current: AsideTab) => {
    const idx = ASIDE_TABS.indexOf(current);
    let nextIdx = -1;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % ASIDE_TABS.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + ASIDE_TABS.length) % ASIDE_TABS.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = ASIDE_TABS.length - 1;
    if (nextIdx < 0) return;
    e.preventDefault();
    const nextTab = ASIDE_TABS[nextIdx]!;
    setTab(nextTab);
    tabRefs.current[nextTab]?.focus();
  };
  return handleTabKeyDown;
}

type UseAsideContentOptions = {
  space: SpaceDetail;
  files: Artifact[];
  approvals: Approval[];
  questions: Message[];
  asideWidth: number;
  setAsideWidth: Dispatch<SetStateAction<number>>;
  setResizing: Dispatch<SetStateAction<boolean>>;
};

function useAsideContent({
  space,
  files,
  approvals,
  questions,
  asideWidth,
  setAsideWidth,
  setResizing,
}: UseAsideContentOptions) {
  const roomScenarios = useMemo(() => {
    const bySeries = new Map<string, Artifact>();
    for (const f of files) {
      if (!isScenarioArtifact(f)) continue;
      const key = f.series_id || f.artifact_id;
      const prev = bySeries.get(key);
      if (!prev || (f.version ?? 1) > (prev.version ?? 1)) {
        bySeries.set(key, f);
      }
    }
    return [...bySeries.values()];
  }, [files]);

  const nonScenarioFiles = useMemo(() => files.filter((f) => !isScenarioArtifact(f)), [files]);

  const latestFiles = useMemo(() => {
    const latest = new Map<string, Artifact>();
    for (const f of nonScenarioFiles) {
      const id = f.series_id ?? f.artifact_id;
      const seen = latest.get(id);
      if (!seen || (f.version ?? 1) > (seen.version ?? 1)) latest.set(id, f);
    }
    return [...latest.values()];
  }, [nonScenarioFiles]);

  const [fileTextStates, setFileTextStates] = useState<Map<string, RoomFileItem>>(() => new Map());

  const loadFileStates = useCallback(async () => {
    if (nonScenarioFiles.length === 0) {
      setFileTextStates(new Map());
      return;
    }
    try {
      const page = await gridsApi.listRoomFiles(space.space_id, { limit: 200 });
      setFileTextStates(new Map(page.files.map((item) => [item.artifact_id, item])));
    } catch {}
  }, [space.space_id, nonScenarioFiles.length]);

  useEffect(() => {
    void loadFileStates();
  }, [loadFileStates, nonScenarioFiles]);

  const anyFileReading = useMemo(() => {
    for (const st of fileTextStates.values()) {
      if (st.text_state === "waiting" || st.text_state === "reading") return true;
    }
    return false;
  }, [fileTextStates]);

  useEffect(() => {
    if (!anyFileReading) return;
    return startVisibleInterval(() => void loadFileStates(), 3000);
  }, [anyFileReading, loadFileStates]);

  const persistWidth = useCallback((w: number) => {
    const clamped = Math.max(256, Math.min(520, Math.round(w)));
    setAsideWidth(clamped);
    try {
      localStorage.setItem(ASIDE_WIDTH_KEY, String(clamped));
    } catch {}
  }, []);

  const startResize = (e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = asideWidth;
    setResizing(true);
    const onMove = (ev: PointerEvent) => {
      persistWidth(startW + (startX - ev.clientX));
    };
    const onUp = () => {
      setResizing(false);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const pendingApprovals = approvals.filter((a) => a.status === "pending");
  const waitingWords = [
    pendingApprovals.length > 0 && `${pendingApprovals.length} waiting for approval`,
    questions.length > 0 && `${questions.length} waiting for an answer`,
  ]
    .filter(Boolean)
    .join(", ");
  return {
    roomScenarios,
    nonScenarioFiles,
    latestFiles,
    fileTextStates,
    startResize,
    pendingApprovals,
    waitingWords,
  };
}

type UseAsideActionsOptions = {
  space: SpaceDetail;
  onOpenArtifact: (artifactId: string) => void;
  onAttachArtifactToSandbox: (artifact: Artifact) => void;
  onMemoriesChanged: () => void;
  onDeleteMemory: ((memoryId: string) => Promise<void>) | undefined;
  onRemoveScenario: (artifact: Artifact) => Promise<void>;
  onBindingsChanged: () => void;
  closed: boolean;
  canSandboxPython: boolean;
  asideScrollRef: RefObject<HTMLDivElement | null>;
  calcHeadingRef: RefObject<HTMLSpanElement | null>;
  removingScenarioId: string | null;
  setRemovingScenarioId: Dispatch<SetStateAction<string | null>>;
  fileTextStates: Map<string, RoomFileItem>;
};

type UseFileRowOptions = {
  space: SpaceDetail;
  onOpenArtifact: (artifactId: string) => void;
  onAttachArtifactToSandbox: (artifact: Artifact) => void;
  closed: boolean;
  canSandboxPython: boolean;
  fileTextStates: Map<string, RoomFileItem>;
  cancelPrefetchRef: RefObject<((abortInflight?: boolean) => void) | null>;
  prefetchingIdRef: RefObject<string | null>;
};

function useFileRow({
  space,
  onOpenArtifact,
  onAttachArtifactToSandbox,
  closed,
  canSandboxPython,
  fileTextStates,
  cancelPrefetchRef,
  prefetchingIdRef,
}: UseFileRowOptions) {
  const renderFileRow = (f: Artifact) => {
    const rf = fileTextStates.get(f.artifact_id);
    const state = rf?.text_state;
    const ext = fileKind(f.name, f.kind);
    const startHoverPrefetch = () => {
      if (prefetchingIdRef.current === f.artifact_id && cancelPrefetchRef.current) return;
      cancelPrefetchRef.current?.(true);
      prefetchingIdRef.current = f.artifact_id;
      cancelPrefetchRef.current = schedulePrefetchDocument(space.space_id, f.artifact_id, {
        kind: f.render_mode || f.kind,
        name: f.name,
        sizeBytes: f.size_bytes,
      });
    };
    const cancelHoverPrefetch = (abortInflight = true) => {
      if (prefetchingIdRef.current !== f.artifact_id) return;
      cancelPrefetchRef.current?.(abortInflight);
      cancelPrefetchRef.current = null;
      prefetchingIdRef.current = null;
    };
    return (
      <div key={f.artifact_id} className="sidecard-file-row">
        <button
          type="button"
          className="aside-file-main link-btn"
          onMouseEnter={startHoverPrefetch}
          onMouseLeave={() => cancelHoverPrefetch(true)}
          onFocus={startHoverPrefetch}
          onBlur={() => cancelHoverPrefetch(true)}
          onClick={() => {
            cancelHoverPrefetch(false);
            onOpenArtifact(f.artifact_id);
          }}
        >
          <FileText size={13} className="shrink-0" />
          <div className="sidecard-file-text">
            <div className="sidecard-file-name truncate">{f.title || f.name}</div>
            {(state === "waiting" ||
              state === "reading" ||
              state === "no_text" ||
              state === "failed" ||
              (f.version ?? 1) > 1) && (
              <div className="lbl aside-file-meta">
                {(f.version ?? 1) > 1 && <span>v{f.version}</span>}
                {state === "waiting" && (
                  <Badge variant="secondary" title="Waiting to read text">
                    Waiting
                  </Badge>
                )}
                {state === "reading" && (
                  <Badge variant="accent" title="Reading text in the background">
                    <Loader2 size={10} className="animate-spin" />
                    Reading{rf?.pages_read ? ` p. ${rf.pages_read}` : "…"}
                  </Badge>
                )}
                {state === "no_text" && (
                  <Badge variant="warning" title={rf?.notice || "No readable text was found in this file"}>
                    No text found
                  </Badge>
                )}
                {state === "failed" && (
                  <Badge variant="destructive" title={rf?.error || "File text could not be read"}>
                    Couldn&apos;t read
                  </Badge>
                )}
              </div>
            )}
          </div>
          <span
            className="sidecard-file-sub"
            title={f.size_bytes ? `${ext} · ${formatBytes(f.size_bytes)}` : ext}
          >
            {ext}
          </span>
        </button>
        {!closed && canSandboxPython && (
          <button
            type="button"
            className="icon-tiny sidecard-row-act"
            title="Attach to next prompt for Python sandbox analysis"
            aria-label={`Use ${f.name} in sandbox`}
            onClick={() => onAttachArtifactToSandbox(f)}
          >
            <Code2 size={12} />
          </button>
        )}
      </div>
    );
  };
  return renderFileRow;
}

function useAsideActions({
  space,
  onOpenArtifact,
  onAttachArtifactToSandbox,
  onMemoriesChanged,
  onDeleteMemory,
  onRemoveScenario,
  onBindingsChanged,
  closed,
  canSandboxPython,
  asideScrollRef,
  calcHeadingRef,
  removingScenarioId,
  setRemovingScenarioId,
  fileTextStates,
}: UseAsideActionsOptions) {
  const deletePin = async (memoryId: string) => {
    if (onDeleteMemory) {
      await onDeleteMemory(memoryId);
      return;
    }
    try {
      await api.deleteMemory(space.space_id, memoryId);
      onMemoriesChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not remove pinned note");
    }
  };

  const removeScenario = async (sc: Artifact) => {
    if (removingScenarioId) return;
    const title = sc.title || sc.name;
    const ok = await confirmDialog({
      title: `Remove “${title}” from this room?`,
      body: "It will be removed from this room and agents here will no longer be able to use this room copy. Library calculators and exported Excel files are not removed.",
      confirm: "Remove",
      danger: true,
    });
    if (!ok) return;
    setRemovingScenarioId(sc.artifact_id);
    try {
      await onRemoveScenario(sc);
      window.requestAnimationFrame(() => {
        const nextCard = asideScrollRef.current?.querySelector<HTMLButtonElement>(
          ".sidecard-calc-card .link-cover",
        );
        (nextCard ?? calcHeadingRef.current)?.focus();
      });
    } catch (err) {
      toast.error((err as Error).message || "Could not remove calculator");
    } finally {
      setRemovingScenarioId(null);
    }
  };

  const confirmLink = async (bindingId: string, externalUserId: string) => {
    try {
      await api.confirmChannelLink(bindingId, externalUserId);
      toast.success("External channel identity linked");
      onBindingsChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not confirm link");
    }
  };

  const cancelPrefetchRef = useRef<((abortInflight?: boolean) => void) | null>(null);
  const prefetchingIdRef = useRef<string | null>(null);
  useEffect(() => () => cancelPrefetchRef.current?.(true), []);

  const renderFileRow = useFileRow({
    space,
    onOpenArtifact,
    onAttachArtifactToSandbox,
    closed,
    canSandboxPython,
    fileTextStates,
    cancelPrefetchRef,
    prefetchingIdRef,
  });
  return { deletePin, removeScenario, confirmLink, renderFileRow };
}

type FilesHeaderProps = {
  onUploadFiles: (files: FileList) => void;
  closed: boolean;
  canDiff: true;
  compareMode: boolean;
  setCompareMode: Dispatch<SetStateAction<boolean>>;
  compareLeft: string;
  setCompareLeft: Dispatch<SetStateAction<string>>;
  compareRight: string;
  setCompareRight: Dispatch<SetStateAction<string>>;
  nonScenarioFiles: Artifact[];
  limit: number | undefined;
};

function FilesHeader({
  onUploadFiles,
  closed,
  canDiff,
  compareMode,
  setCompareMode,
  compareLeft,
  setCompareLeft,
  compareRight,
  setCompareRight,
  nonScenarioFiles,
  limit,
}: FilesHeaderProps) {
  return (
    <div className="sidecard-head">
      <span className="sidecard-title">{limit ? "Active sources" : "Files"}</span>
      <div className="sidecard-head-acts">
        {canDiff && nonScenarioFiles.length >= 2 && (
          <button
            type="button"
            className={cn("icon-tiny", compareMode && "is-on")}
            title="Compare two files"
            aria-label="Compare two files"
            onClick={() => {
              setCompareMode((m) => !m);
              if (!compareLeft && nonScenarioFiles[0]) setCompareLeft(nonScenarioFiles[0].artifact_id);
              if (!compareRight && nonScenarioFiles[1]) setCompareRight(nonScenarioFiles[1].artifact_id);
            }}
          >
            <GitCompare size={13} />
          </button>
        )}
        {!closed && (
          <label className="icon-tiny" title="Upload files" aria-label="Upload files">
            <Plus size={14} />
            <input
              type="file"
              multiple
              className="sr-only"
              onChange={(e) => {
                if (e.target.files?.length) onUploadFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </label>
        )}
      </div>
    </div>
  );
}

type CompareFilesFormProps = {
  onCompareFiles: (leftId: string, rightId: string) => void;
  setCompareMode: Dispatch<SetStateAction<boolean>>;
  compareLeft: string;
  setCompareLeft: Dispatch<SetStateAction<string>>;
  compareRight: string;
  setCompareRight: Dispatch<SetStateAction<string>>;
  nonScenarioFiles: Artifact[];
};

function CompareFilesForm({
  onCompareFiles,
  setCompareMode,
  compareLeft,
  setCompareLeft,
  compareRight,
  setCompareRight,
  nonScenarioFiles,
}: CompareFilesFormProps) {
  return (
    <div className="sidecard-form-card">
      <select value={compareLeft} onChange={(e) => setCompareLeft(e.target.value)} className="version-select">
        {nonScenarioFiles.map((f) => (
          <option key={f.artifact_id} value={f.artifact_id}>
            {f.title || f.name}
            {f.version ? ` (v${f.version})` : ""}
          </option>
        ))}
      </select>
      <select
        value={compareRight}
        onChange={(e) => setCompareRight(e.target.value)}
        className="version-select"
      >
        {nonScenarioFiles.map((f) => (
          <option key={f.artifact_id} value={f.artifact_id}>
            {f.title || f.name}
            {f.version ? ` (v${f.version})` : ""}
          </option>
        ))}
      </select>
      <Button
        size="sm"
        variant="accent"
        disabled={!compareLeft || !compareRight || compareLeft === compareRight}
        onClick={() => {
          onCompareFiles(compareLeft, compareRight);
          setCompareMode(false);
        }}
      >
        Compare selected
      </Button>
    </div>
  );
}

type FilesListProps = {
  setTab: (next: AsideTab) => void;
  tabRefs: RefObject<Record<AsideTab, HTMLButtonElement | null>>;
  latestFiles: Artifact[];
  renderFileRow: (f: Artifact) => JSX.Element;
  shownFiles: Artifact[];
  moreCount: number;
};

function FilesList({ setTab, tabRefs, latestFiles, renderFileRow, shownFiles, moreCount }: FilesListProps) {
  return (
    <div className="sidecard-list">
      {shownFiles.map(renderFileRow)}
      {moreCount > 0 && (
        <button
          type="button"
          className="sidecard-more-btn"
          onClick={() => {
            setTab("files");
            window.requestAnimationFrame(() => tabRefs.current.files?.focus());
          }}
        >
          View all {latestFiles.length} files →
        </button>
      )}
    </div>
  );
}

type AsideTabsProps = {
  tasks: SpaceTaskSummary[];
  tab: AsideTab;
  setTab: (next: AsideTab) => void;
  tabRefs: RefObject<Record<AsideTab, HTMLButtonElement | null>>;
  handleTabKeyDown: (e: React.KeyboardEvent, current: AsideTab) => void;
  latestFiles: Artifact[];
  waitingWords: string;
  activeTasks: SpaceTaskSummary[];
};

function AsideTabs({
  tasks,
  tab,
  setTab,
  tabRefs,
  handleTabKeyDown,
  latestFiles,
  waitingWords,
  activeTasks,
}: AsideTabsProps) {
  return (
    <div className="aside-tabs" role="tablist" aria-label="Room context tabs">
      <button
        ref={(el) => {
          tabRefs.current.overview = el;
        }}
        id="aside-tab-overview"
        type="button"
        role="tab"
        tabIndex={tab === "overview" ? 0 : -1}
        aria-selected={tab === "overview"}
        aria-controls="aside-panel-overview"
        className={cn("aside-tab", tab === "overview" && "is-on")}
        onKeyDown={(e) => handleTabKeyDown(e, "overview")}
        onClick={() => setTab("overview")}
      >
        {waitingWords && <span className="aside-tab-dot is-warn" aria-hidden="true" title={waitingWords} />}
        <span>Overview</span>
        {waitingWords && <span className="sr-only">{`, ${waitingWords}`}</span>}
      </button>
      <button
        ref={(el) => {
          tabRefs.current.files = el;
        }}
        id="aside-tab-files"
        type="button"
        role="tab"
        tabIndex={tab === "files" ? 0 : -1}
        aria-selected={tab === "files"}
        aria-controls="aside-panel-files"
        className={cn("aside-tab", tab === "files" && "is-on")}
        onKeyDown={(e) => handleTabKeyDown(e, "files")}
        onClick={() => setTab("files")}
      >
        <span>Files</span>
        {latestFiles.length > 0 && <span className="aside-tab-ct">· {latestFiles.length}</span>}
      </button>
      <button
        ref={(el) => {
          tabRefs.current.runs = el;
        }}
        id="aside-tab-runs"
        type="button"
        role="tab"
        tabIndex={tab === "runs" ? 0 : -1}
        aria-selected={tab === "runs"}
        aria-controls="aside-panel-runs"
        className={cn("aside-tab", tab === "runs" && "is-on")}
        onKeyDown={(e) => handleTabKeyDown(e, "runs")}
        onClick={() => setTab("runs")}
      >
        {activeTasks.length > 0 && <span className="dot running aside-tab-dot" aria-hidden="true" />}
        <span>Runs</span>
        {tasks.length > 0 && <span className="aside-tab-ct">· {tasks.length}</span>}
      </button>
    </div>
  );
}

type PendingApprovalsSectionProps = {
  space: SpaceDetail;
  onApprovalsChanged: () => void;
  pendingApprovals: Approval[];
};

function PendingApprovalsSection({
  space,
  onApprovalsChanged,
  pendingApprovals,
}: PendingApprovalsSectionProps) {
  return (
    <section className="sidecard-sec" aria-label="Waiting for approval">
      <div className="sidecard-head">
        <span className="sidecard-title sidecard-title-warn">
          Waiting for approval · {pendingApprovals.length}
        </span>
      </div>
      <div className="sidecard-list">
        {pendingApprovals.map((a) => (
          <ApprovalCard
            key={a.approval_id}
            approval={{ ...a, space_id: a.space_id || space.space_id }}
            compact
            onDecided={() => onApprovalsChanged()}
          />
        ))}
      </div>
    </section>
  );
}

type WaitingQuestionsSectionProps = {
  questions: Message[];
  onShowMessage: ((messageId: string) => void) | undefined;
};

function WaitingQuestionsSection({ questions, onShowMessage }: WaitingQuestionsSectionProps) {
  return (
    <section className="sidecard-sec" aria-label="Waiting for an answer">
      <div className="sidecard-head">
        <span className="sidecard-title sidecard-title-warn">Waiting for an answer · {questions.length}</span>
      </div>
      <div className="sidecard-list">
        {questions.map((q) => (
          <div key={q.message_id} className="approval-card is-compact" style={{ fontSize: 13 }}>
            <div style={{ overflowWrap: "anywhere" }}>{String(q.body.spec?.question ?? "")}</div>
            <button type="button" className="link-btn" onClick={() => onShowMessage?.(q.message_id)}>
              Show in chat
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}

type CalculatorsSectionProps = {
  closed: boolean;
  calcHeadingRef: RefObject<HTMLSpanElement | null>;
  setScenarioPickerOpen: Dispatch<SetStateAction<boolean>>;
  removingScenarioId: string | null;
  roomScenarios: Artifact[];
  removeScenario: (sc: Artifact) => Promise<void>;
};

function CalculatorsSection({
  closed,
  calcHeadingRef,
  setScenarioPickerOpen,
  removingScenarioId,
  roomScenarios,
  removeScenario,
}: CalculatorsSectionProps) {
  return (
    <section className="sidecard-sec" aria-label="Calculators">
      <div className="sidecard-head">
        <span ref={calcHeadingRef} tabIndex={-1} className="sidecard-title">
          {roomScenarios.length === 1 ? "Linked calculator" : "Calculators"}
        </span>
        {!closed && (
          <button
            type="button"
            className="icon-tiny"
            title="New calculator"
            aria-label="New calculator"
            onClick={() => setScenarioPickerOpen(true)}
          >
            <Plus size={14} />
          </button>
        )}
      </div>
      {roomScenarios.length > 0 ? (
        <div className="sidecard-list">
          {roomScenarios.map((sc) => {
            const title = sc.title || sc.name;
            const hl = Array.isArray(sc.meta?.headline)
              ? (sc.meta.headline as ScenarioHeadline[]).slice(0, 2)
              : [];
            return (
              <div key={sc.artifact_id} className="sidecard-calc-card is-link">
                <div className="sidecard-calc-top">
                  <button
                    type="button"
                    className="link-cover sidecard-calc-title truncate"
                    onClick={() => navigateToScenario(sc.artifact_id)}
                  >
                    {title}
                  </button>
                  <span className="sidecard-calc-open">
                    {sc.version ? <span className="lbl">v{sc.version}</span> : null}
                    <ArrowUpRight size={13} aria-hidden="true" />
                    {!closed && sc.can_remove === true && (
                      <button
                        type="button"
                        className="icon-tiny sidecard-row-act above"
                        title="Remove calculator from this room"
                        aria-label={`Remove ${title} from room`}
                        disabled={removingScenarioId === sc.artifact_id}
                        onClick={() => void removeScenario(sc)}
                      >
                        <Trash2 size={11} />
                      </button>
                    )}
                  </span>
                </div>
                {hl.length > 0 && (
                  <div className="sidecard-calc-nums">
                    {hl.map((h, i) => (
                      <div key={i} className="sidecard-calc-stat">
                        <span className="sidecard-calc-k">{h.label}</span>
                        <strong className="sidecard-calc-v">{h.text}</strong>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="sidecard-empty">
          {closed ? "No calculators linked." : "Add a calculator model with +."}
        </div>
      )}
    </section>
  );
}

type PinnedMemoriesSectionProps = {
  memories: RoomMemory[];
  closed: boolean;
  highlightedNoteId: string | null;
  pinFormOpen: boolean;
  setPinFormOpen: Dispatch<SetStateAction<boolean>>;
  newPin: ReturnType<typeof useNewPin>;
  deletePin: (memoryId: string) => Promise<void>;
};

function PinnedMemoriesSection({
  memories,
  closed,
  highlightedNoteId,
  pinFormOpen,
  setPinFormOpen,
  newPin,
  deletePin,
}: PinnedMemoriesSectionProps) {
  const { pinTitle, setPinTitle, pinBody, setPinBody, pinning, createPin } = newPin;

  return (
    <section className="sidecard-sec" aria-label="Pinned for agents">
      <div className="sidecard-head">
        <span className="sidecard-title">Pinned for agents</span>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <a href="/memories" className="link-btn" style={{ fontSize: 11.5 }}>
            All memories
          </a>
          {!closed && (
            <button
              type="button"
              className="icon-tiny"
              title="Add a note the agents always keep in mind"
              aria-label="Add a pinned note"
              onClick={() => setPinFormOpen((o) => !o)}
            >
              <Plus size={14} />
            </button>
          )}
        </div>
      </div>

      {pinFormOpen && (
        <form onSubmit={(e) => void createPin(e)} className="sidecard-form-card">
          <input
            value={pinTitle}
            onChange={(e) => setPinTitle(e.target.value)}
            placeholder="Note title"
            className="sidecard-input"
          />
          <textarea
            rows={3}
            required
            value={pinBody}
            onChange={(e) => setPinBody(e.target.value)}
            placeholder="Key assumption, thesis, or constraint for agents in this space…"
            className="sidecard-textarea"
          />
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 6 }}>
            <Button size="sm" variant="ghost" onClick={() => setPinFormOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" variant="accent" type="submit" disabled={pinning}>
              Save
            </Button>
          </div>
        </form>
      )}

      {memories.length > 0 ? (
        <div className="sidecard-list">
          {memories.map((m) => (
            <div
              key={m.memory_id}
              data-note-id={m.memory_id}
              data-highlighted={highlightedNoteId === m.memory_id ? "true" : undefined}
              className={cn("sidecard-pin-card", highlightedNoteId === m.memory_id && "is-search-focus")}
            >
              <div className="sidecard-pin-top">
                <strong className="sidecard-pin-title">{m.title}</strong>
                {!closed && (
                  <button
                    type="button"
                    className="icon-tiny sidecard-row-act"
                    title="Remove pinned note"
                    aria-label="Remove pinned note"
                    onClick={() => void deletePin(m.memory_id)}
                  >
                    <Trash2 size={11} />
                  </button>
                )}
              </div>
              <div className="sidecard-pin-body">
                {m.body.slice(0, 200)}
                {m.body.length > 200 ? "…" : ""}
              </div>
              {m.agent_visible === false && (
                <div className="lbl" style={{ marginTop: 4, color: "var(--warn-ink)" }}>
                  Pre-join epoch · hidden from agents
                </div>
              )}
            </div>
          ))}
        </div>
      ) : !pinFormOpen ? (
        <div className="sidecard-empty">
          {closed ? "No pinned notes." : "Pin key assumptions or rules for agents."}
        </div>
      ) : null}
    </section>
  );
}

type PeopleSectionProps = {
  space: SpaceDetail;
  onOpenInvite: () => void;
  closed: boolean;
  onlineIds: Set<string>;
};

function PeopleSection({ space, onOpenInvite, closed, onlineIds }: PeopleSectionProps) {
  return (
    <section className="sidecard-sec" aria-label="People">
      <div className="sidecard-head">
        <span className="sidecard-title">People · {space.people.length}</span>
        {space.kind === "private" && !closed && (
          <button
            type="button"
            className="icon-tiny"
            title="Invite people"
            aria-label="Invite people"
            onClick={onOpenInvite}
          >
            <UserPlus size={13} />
          </button>
        )}
      </div>
      <div className="sidecard-list">
        {space.people.map((p) => (
          <div key={p.principal_id} className="aside-person-row">
            <Avatar pid={p.principal_id} name={p.display_name} />
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="truncate" style={{ fontSize: 12.5, fontWeight: 500 }}>
                {p.display_name}
              </div>
            </div>
            {onlineIds.has(p.principal_id) && (
              <span className="dot done" title="Viewing now" aria-label="Online" />
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

type LinkedChannelsSectionProps = {
  bindings: ChannelBinding[];
  closed: boolean;
  confirmLink: (bindingId: string, externalUserId: string) => Promise<void>;
};

function LinkedChannelsSection({ bindings, closed, confirmLink }: LinkedChannelsSectionProps) {
  return (
    <section className="sidecard-sec" aria-label="Linked channels">
      <div className="sidecard-head">
        <span className="sidecard-title">Linked channels</span>
      </div>
      <div className="sidecard-list">
        {bindings.map((b) => (
          <div key={b.binding_id} className="sidecard-bridge-card">
            <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
              <Badge variant="outline" className="shrink-0">
                {b.provider}
              </Badge>
              <strong style={{ fontSize: 12.5, minWidth: 0, overflowWrap: "anywhere" }}>
                {b.external_channel_name || b.external_channel_id}
              </strong>
            </div>
            {!closed &&
              (b.my_pending_links ?? []).map((extId) => (
                <div
                  key={extId}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 6,
                    marginTop: 6,
                  }}
                >
                  <span className="lbl">Confirm link: {extId}</span>
                  <Button size="sm" variant="accent" onClick={() => void confirmLink(b.binding_id, extId)}>
                    <CheckCircle2 size={12} /> Confirm
                  </Button>
                </div>
              ))}
          </div>
        ))}
      </div>
    </section>
  );
}

type RecentRunsSectionProps = {
  onOpenTask: (taskId: string) => void;
  activeTasks: SpaceTaskSummary[];
  allRecentTasks: SpaceTaskSummary[];
};

function RecentRunsSection({ onOpenTask, activeTasks, allRecentTasks }: RecentRunsSectionProps) {
  return (
    <section className="sidecard-sec" aria-label="Runs">
      <div className="sidecard-head">
        <span className="sidecard-title">Recent runs</span>
        {activeTasks.length > 0 && (
          <span className="lbl" style={{ color: "var(--accent-ink)" }}>
            {activeTasks.length} running
          </span>
        )}
      </div>
      {allRecentTasks.length > 0 ? (
        <div className="sidecard-list">
          {allRecentTasks.map((t) => {
            const live = !["done", "completed", "failed", "cancelled", "canceled"].includes(t.status);
            return (
              <button
                key={t.task_id}
                type="button"
                className="sidecard-run-row"
                title={t.prompt ?? undefined}
                onClick={() => onOpenTask(t.task_id)}
              >
                <span className={cn("dot", live ? "running" : t.status === "failed" ? "failed" : "done")} />
                <span className="truncate" style={{ flex: 1, textAlign: "left" }}>
                  {runTitle(t)}
                </span>
                {(live || t.status === "failed") && (
                  <span className="lbl">{live ? "running" : "failed"}</span>
                )}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="sidecard-empty">No agent runs in this space yet.</div>
      )}
    </section>
  );
}

function useNewPin(
  space: SpaceDetail,
  onMemoriesChanged: () => void,
  setPinFormOpen: Dispatch<SetStateAction<boolean>>,
) {
  const [pinTitle, setPinTitle] = useState("");
  const [pinBody, setPinBody] = useState("");
  const [pinning, setPinning] = useState(false);
  const createPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinBody.trim() || pinning) return;
    setPinning(true);
    try {
      await api.createMemory(space.space_id, {
        title: pinTitle.trim() || "Pinned note",
        body: pinBody.trim(),
      });
      setPinTitle("");
      setPinBody("");
      setPinFormOpen(false);
      toast.success("Pinned to room context");
      onMemoriesChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not pin note");
    } finally {
      setPinning(false);
    }
  };
  return { pinTitle, setPinTitle, pinBody, setPinBody, pinning, createPin };
}

type FilesSectionProps = {
  onCompareFiles: (leftId: string, rightId: string) => void;
  onUploadFiles: (files: FileList) => void;
  closed: boolean;
  canDiff: true;
  setTab: (next: AsideTab) => void;
  tabRefs: RefObject<Record<AsideTab, HTMLButtonElement | null>>;
  nonScenarioFiles: Artifact[];
  latestFiles: Artifact[];
  renderFileRow: (f: Artifact) => JSX.Element;
  compareMode: boolean;
  setCompareMode: Dispatch<SetStateAction<boolean>>;
  compareLeft: string;
  setCompareLeft: Dispatch<SetStateAction<string>>;
  compareRight: string;
  setCompareRight: Dispatch<SetStateAction<string>>;
  limit: number | undefined;
  shownFiles: Artifact[];
  moreCount: number;
};

function FilesSection({
  onCompareFiles,
  onUploadFiles,
  closed,
  canDiff,
  setTab,
  tabRefs,
  nonScenarioFiles,
  latestFiles,
  renderFileRow,
  compareMode,
  setCompareMode,
  compareLeft,
  setCompareLeft,
  compareRight,
  setCompareRight,
  limit,
  shownFiles,
  moreCount,
}: FilesSectionProps) {
  return (
    <section className="sidecard-sec" data-testid="conclave-aside-files" aria-label="Files">
      <FilesHeader
        onUploadFiles={onUploadFiles}
        closed={closed}
        canDiff={canDiff}
        compareMode={compareMode}
        setCompareMode={setCompareMode}
        compareLeft={compareLeft}
        setCompareLeft={setCompareLeft}
        compareRight={compareRight}
        setCompareRight={setCompareRight}
        nonScenarioFiles={nonScenarioFiles}
        limit={limit}
      />

      {canDiff && compareMode && nonScenarioFiles.length >= 2 && (
        <CompareFilesForm
          onCompareFiles={onCompareFiles}
          setCompareMode={setCompareMode}
          compareLeft={compareLeft}
          setCompareLeft={setCompareLeft}
          compareRight={compareRight}
          setCompareRight={setCompareRight}
          nonScenarioFiles={nonScenarioFiles}
        />
      )}

      {shownFiles.length > 0 ? (
        <FilesList
          setTab={setTab}
          tabRefs={tabRefs}
          latestFiles={latestFiles}
          renderFileRow={renderFileRow}
          shownFiles={shownFiles}
          moreCount={moreCount}
        />
      ) : (
        <div className="sidecard-empty">
          {closed ? "No files in this room." : "Drop files here or tap + to add sources."}
        </div>
      )}
    </section>
  );
}

type AsidePanelProps = {
  space: SpaceDetail;
  memories: RoomMemory[];
  questions: Message[];
  onShowMessage: ((messageId: string) => void) | undefined;
  bindings: ChannelBinding[];
  onOpenTask: (taskId: string) => void;
  onOpenInvite: () => void;
  onApprovalsChanged: () => void;
  closed: boolean;
  canCalculators: boolean;
  canPinnedMemory: boolean;
  canChatBridges: boolean;
  tab: AsideTab;
  asideScrollRef: RefObject<HTMLDivElement | null>;
  highlightedNoteId: string | null;
  roomScenarios: Artifact[];
  pendingApprovals: Approval[];
  onlineIds: Set<string>;
  activeTasks: SpaceTaskSummary[];
  allRecentTasks: SpaceTaskSummary[];
  pinFormOpen: boolean;
  setPinFormOpen: Dispatch<SetStateAction<boolean>>;
  newPin: {
    pinTitle: string;
    setPinTitle: Dispatch<SetStateAction<string>>;
    pinBody: string;
    setPinBody: Dispatch<SetStateAction<string>>;
    pinning: boolean;
    createPin: (e: React.FormEvent) => Promise<void>;
  };
  calcHeadingRef: RefObject<HTMLSpanElement | null>;
  removingScenarioId: string | null;
  asideActions: ReturnType<typeof useAsideActions>;
  renderFilesSection: (limit?: number) => JSX.Element;
  setScenarioPickerOpen: Dispatch<SetStateAction<boolean>>;
};

function AsidePanel({
  space,
  memories,
  questions,
  onShowMessage,
  bindings,
  onOpenTask,
  onOpenInvite,
  onApprovalsChanged,
  closed,
  canCalculators,
  canPinnedMemory,
  canChatBridges,
  tab,
  asideScrollRef,
  highlightedNoteId,
  roomScenarios,
  pendingApprovals,
  onlineIds,
  activeTasks,
  allRecentTasks,
  pinFormOpen,
  setPinFormOpen,
  newPin,
  calcHeadingRef,
  removingScenarioId,
  asideActions,
  renderFilesSection,
  setScenarioPickerOpen,
}: AsidePanelProps) {
  const { deletePin, removeScenario, confirmLink } = asideActions;

  return (
    <div
      ref={asideScrollRef}
      id={`aside-panel-${tab}`}
      className="aside-scroll"
      role="tabpanel"
      aria-labelledby={`aside-tab-${tab}`}
      tabIndex={0}
    >
      {tab === "overview" && (
        <>
          {pendingApprovals.length > 0 && (
            <PendingApprovalsSection
              space={space}
              onApprovalsChanged={onApprovalsChanged}
              pendingApprovals={pendingApprovals}
            />
          )}

          {questions.length > 0 && (
            <WaitingQuestionsSection questions={questions} onShowMessage={onShowMessage} />
          )}

          {renderFilesSection(5)}

          {canCalculators && (
            <CalculatorsSection
              closed={closed}
              calcHeadingRef={calcHeadingRef}
              setScenarioPickerOpen={setScenarioPickerOpen}
              removingScenarioId={removingScenarioId}
              roomScenarios={roomScenarios}
              removeScenario={removeScenario}
            />
          )}

          {canPinnedMemory && (
            <PinnedMemoriesSection
              memories={memories}
              closed={closed}
              highlightedNoteId={highlightedNoteId}
              pinFormOpen={pinFormOpen}
              setPinFormOpen={setPinFormOpen}
              newPin={newPin}
              deletePin={deletePin}
            />
          )}

          {space.kind !== "personal" && (
            <PeopleSection space={space} onOpenInvite={onOpenInvite} closed={closed} onlineIds={onlineIds} />
          )}

          {canChatBridges && bindings.length > 0 && (
            <LinkedChannelsSection bindings={bindings} closed={closed} confirmLink={confirmLink} />
          )}
        </>
      )}

      {tab === "files" && renderFilesSection()}

      {tab === "runs" && (
        <RecentRunsSection
          onOpenTask={onOpenTask}
          activeTasks={activeTasks}
          allRecentTasks={allRecentTasks}
        />
      )}
    </div>
  );
}

export function SpaceAside({
  space,
  files,
  memories,
  focusNoteId,
  tasks,
  approvals,
  questions = [],
  onShowMessage,
  presence,
  bindings,
  mobileOpen = false,
  tab: controlledTab,
  onTabChange,
  onCloseMobile,
  onOpenArtifact,
  onCompareFiles,
  onAttachArtifactToSandbox,
  onOpenTask,
  onUploadFiles,
  onOpenInvite,
  onMemoriesChanged,
  onDeleteMemory,
  onRemoveScenario,
  onBindingsChanged,
  onApprovalsChanged,
}: SpaceAsideProps) {
  const closed = Boolean(space.closed_at);
  const canDiff = true;
  const canSandboxPython = useFeature("sandbox_python");
  const canCalculators = useFeature("calculators");
  const canPinnedMemory = useFeature("memory");
  const canChatBridges = useFeature("microsoft_teams");
  const canVerification = useFeature("verification");
  const [internalTab, setInternalTab] = useState<AsideTab>("overview");
  const tab = controlledTab ?? internalTab;
  const setTab = useCallback(
    (next: AsideTab) => {
      if (onTabChange) onTabChange(next);
      else setInternalTab(next);
    },
    [onTabChange],
  );
  useEffect(() => {
    if (!onTabChange) setInternalTab("overview");
    setCompareMode(false);
    setCompareLeft("");
    setCompareRight("");
    setPinFormOpen(false);
  }, [space.space_id, onTabChange]);
  const tabRefs = useRef<Record<AsideTab, HTMLButtonElement | null>>({
    overview: null,
    files: null,
    runs: null,
  });
  const asideScrollRef = useRef<HTMLDivElement>(null);
  const [highlightedNoteId, setHighlightedNoteId] = useState<string | null>(null);
  const handleTabKeyDown = useAsideTabKeys({
    memories,
    focusNoteId,
    setTab,
    tabRefs,
    asideScrollRef,
    setHighlightedNoteId,
  });
  const [asideWidth, setAsideWidth] = useState<number>(readAsideWidth);
  const [resizing, setResizing] = useState(false);
  const {
    roomScenarios,
    nonScenarioFiles,
    latestFiles,
    fileTextStates,
    startResize,
    pendingApprovals,
    waitingWords,
  } = useAsideContent({ space, files, approvals, questions, asideWidth, setAsideWidth, setResizing });
  const onlineIds = new Set(presence.map((p) => p.principal_id));
  const activeTasks = tasks.filter(
    (t) => !["done", "completed", "failed", "cancelled", "canceled"].includes(t.status),
  );
  const allRecentTasks = tasks.slice(0, 30);
  const [pinFormOpen, setPinFormOpen] = useState(false);
  const newPin = useNewPin(space, onMemoriesChanged, setPinFormOpen);

  const calcHeadingRef = useRef<HTMLSpanElement>(null);
  const [removingScenarioId, setRemovingScenarioId] = useState<string | null>(null);
  const asideActions = useAsideActions({
    space,
    onOpenArtifact,
    onAttachArtifactToSandbox,
    onMemoriesChanged,
    onDeleteMemory,
    onRemoveScenario,
    onBindingsChanged,
    closed,
    canSandboxPython,
    asideScrollRef,
    calcHeadingRef,
    removingScenarioId,
    setRemovingScenarioId,
    fileTextStates,
  });
  const { renderFileRow } = asideActions;
  const [compareMode, setCompareMode] = useState(false);
  const [compareLeft, setCompareLeft] = useState("");
  const [compareRight, setCompareRight] = useState("");
  const renderFilesSection = (limit?: number) => {
    const shownFiles = limit ? latestFiles.slice(0, limit) : latestFiles;
    const moreCount = limit ? Math.max(0, latestFiles.length - limit) : 0;
    return (
      <FilesSection
        onCompareFiles={onCompareFiles}
        onUploadFiles={onUploadFiles}
        closed={closed}
        canDiff={canDiff}
        setTab={setTab}
        tabRefs={tabRefs}
        nonScenarioFiles={nonScenarioFiles}
        latestFiles={latestFiles}
        renderFileRow={renderFileRow}
        compareMode={compareMode}
        setCompareMode={setCompareMode}
        compareLeft={compareLeft}
        setCompareLeft={setCompareLeft}
        compareRight={compareRight}
        setCompareRight={setCompareRight}
        limit={limit}
        shownFiles={shownFiles}
        moreCount={moreCount}
      />
    );
  };
  const [scenarioPickerOpen, setScenarioPickerOpen] = useState(false);
  return (
    <aside
      className={cn("aside is-sidecard", resizing && "sidebar-resizing", mobileOpen && "mobile-open")}
      data-testid="conclave-aside"
      style={{ "--aside-w": `${asideWidth}px`, width: asideWidth } as React.CSSProperties}
      aria-label="Room details"
    >
      <div
        className="aside-resizer"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize context panel"
        onPointerDown={startResize}
      />

      <div className="aside-card-shell">
        {mobileOpen && onCloseMobile && (
          <div className="drawer-head">
            <strong>Details</strong>
            <Button size="icon" variant="ghost" onClick={onCloseMobile} aria-label="Close panel">
              <X size={14} />
            </Button>
          </div>
        )}

        <AsideTabs
          tasks={tasks}
          tab={tab}
          setTab={setTab}
          tabRefs={tabRefs}
          handleTabKeyDown={handleTabKeyDown}
          latestFiles={latestFiles}
          waitingWords={waitingWords}
          activeTasks={activeTasks}
        />

        <AsidePanel
          space={space}
          memories={memories}
          questions={questions}
          onShowMessage={onShowMessage}
          bindings={bindings}
          onOpenTask={onOpenTask}
          onOpenInvite={onOpenInvite}
          onApprovalsChanged={onApprovalsChanged}
          closed={closed}
          canCalculators={canCalculators}
          canPinnedMemory={canPinnedMemory}
          canChatBridges={canChatBridges}
          tab={tab}
          asideScrollRef={asideScrollRef}
          highlightedNoteId={highlightedNoteId}
          roomScenarios={roomScenarios}
          pendingApprovals={pendingApprovals}
          onlineIds={onlineIds}
          activeTasks={activeTasks}
          allRecentTasks={allRecentTasks}
          pinFormOpen={pinFormOpen}
          setPinFormOpen={setPinFormOpen}
          newPin={newPin}
          calcHeadingRef={calcHeadingRef}
          removingScenarioId={removingScenarioId}
          asideActions={asideActions}
          renderFilesSection={renderFilesSection}
          setScenarioPickerOpen={setScenarioPickerOpen}
        />

        {!closed && canVerification && (
          <div className="aside-foot">
            <RoomVerificationSetting spaceId={space.space_id} variant="footer" />
          </div>
        )}
      </div>

      {canCalculators && scenarioPickerOpen && (
        <TemplatePickerModal spaceId={space.space_id} onClose={() => setScenarioPickerOpen(false)} />
      )}
    </aside>
  );
}
