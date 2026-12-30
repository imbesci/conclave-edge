import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Quote } from "lucide-react";

import type { EvidenceRef } from "@/lib/api";
import type { ReviewAnchor } from "@/lib/review";
import { SpaceContext } from "@/lib/space-context";
import { cn } from "@/lib/utils";
import { hasOpenRadixDialog, setEvidencePanelOpen } from "../ui/Modal";
import type { ArtifactDrawerHandle } from "./ArtifactDrawer";
import type { DiffRequest } from "./DiffDrawer";


const ArtifactDrawer = lazy(() => import("./ArtifactDrawer").then((m) => ({ default: m.ArtifactDrawer })));
const CitationDrawer = lazy(() => import("./CitationDrawer").then((m) => ({ default: m.CitationDrawer })));
const DiffDrawer = lazy(() => import("./DiffDrawer").then((m) => ({ default: m.DiffDrawer })));
const LineageModal = lazy(() => import("./LineageModal").then((m) => ({ default: m.LineageModal })));

const CLOSE_EVIDENCE_EVENT = "conclave:close-evidence";

/**
 * Close any open EvidenceProvider source panel.
 * Unless `force` is true (e.g. caller already confirmed discard), asks before discarding unsaved edits
 * and returns false if the person chose to stay.
 */
export function closeEvidencePanel(opts?: { force?: boolean }): boolean {
  if (typeof window === "undefined") return true;
  const ev = new CustomEvent<{ force?: boolean }>(CLOSE_EVIDENCE_EVENT, {
    cancelable: true,
    detail: opts,
  });
  return window.dispatchEvent(ev);
}

/** Where the reader is when they open a source: the room decides access, the message or run narrows the search. */
export type EvidenceContext = { spaceId: string; messageId?: string | null };

type Opened = { evidence: EvidenceRef; context: EvidenceContext; anchor?: ReviewAnchor | null; seq: number; overDialog: boolean };

const OpenEvidence = createContext<(evidence: EvidenceRef, context: EvidenceContext) => void>(() => {});

/** Opens the exact page, cell or record behind a figure, from any page. Access is checked again when it opens. */
export const useOpenEvidence = () => useContext(OpenEvidence);

function fileOf(e: EvidenceRef): string | null {
  if (e.artifact_id) return e.artifact_id;
  if ((e.server === "room_files" || e.server === "artifacts") && e.object_ref.startsWith("art_"))
    return e.object_ref.split("#")[0]!;
  return null;
}

function ordOf(e: EvidenceRef): number | null {
  if (e.server !== "room_files" && e.server !== "artifacts") return null;
  const hash = e.object_ref.indexOf("#");
  if (hash < 0) return null;
  const n = Number(e.object_ref.slice(hash + 1));
  return Number.isInteger(n) && n >= 0 ? n : null;
}

function cleanSheetName(sheet?: string | null): string | undefined {
  const raw = (sheet ?? "").trim();
  if (!raw) return undefined;
  if (raw.startsWith("'") && raw.endsWith("'") && raw.length >= 2) {
    return raw.slice(1, -1).replace(/''/g, "'");
  }
  return raw;
}

function cellAnchorOf(e: EvidenceRef): ReviewAnchor | null {
  const sheet = cleanSheetName(e.sheet);
  const range = (e.cell ?? "").trim();
  if (!sheet && !range) return null;
  return {
    kind: "cell",
    ...(sheet ? { sheet } : {}),
    range,
    ...(e.quote ? { quote: e.quote } : {}),
  };
}

/** "Page 12", "Debt!B7", or the record's id: enough to say where a link goes. */
export function evidenceLabel(e: EvidenceRef): string {
  if (e.cell) return e.sheet ? `${e.sheet}!${e.cell}` : e.cell;
  if (e.sheet) return e.sheet;
  if (e.page) return `Page ${e.page}`;
  return fileOf(e) ? "Open file" : e.object_ref;
}

export function EvidenceProvider({
  me = "",
  routeKey = "",
  escapeDisabled = false,
  children,
}: {
  me?: string;
  routeKey?: string;
  escapeDisabled?: boolean;
  children: ReactNode;
}) {
  const seqRef = useRef(0);
  const artifactRef = useRef<ArtifactDrawerHandle>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [diffReq, setDiffReq] = useState<DiffRequest | null>(null);
  const [lineageReq, setLineageReq] = useState<{ artifactId?: string; messageId?: string } | null>(null);
  const [jumpPage, setJumpPage] = useState<number | null>(null);

  useEffect(() => {
    setEvidencePanelOpen(Boolean(opened));
    return () => setEvidencePanelOpen(false);
  }, [opened]);

  const open = useCallback((evidence: EvidenceRef, context: EvidenceContext, anchor?: ReviewAnchor | null) => {
    const show = () => {
      setDiffReq(null);
      setLineageReq(null);
      setJumpPage(null);
      setOpened((prev) => ({
        evidence,
        context,
        anchor,
        seq: ++seqRef.current,
        overDialog: prev ? prev.overDialog : hasOpenRadixDialog(),
      }));
    };
    if (artifactRef.current) artifactRef.current.ifDiscardable(show);
    else show();
  }, []);

  const closeImmediate = useCallback(() => {
    setDiffReq(null);
    setLineageReq(null);
    setJumpPage(null);
    setOpened(null);
  }, []);

  const close = useCallback(() => {
    if (artifactRef.current) artifactRef.current.ifDiscardable(closeImmediate);
    else closeImmediate();
  }, [closeImmediate]);

  // Close when navigating to another page/view or when another drawer/dialog opens.
  const prevRouteRef = useRef(routeKey);
  useEffect(() => {
    if (prevRouteRef.current !== routeKey) {
      prevRouteRef.current = routeKey;
      closeImmediate();
    }
  }, [routeKey, closeImmediate]);

  useEffect(() => {
    const onCloseEvent = (ev: Event) => {
      const force = Boolean((ev as CustomEvent<{ force?: boolean }>).detail?.force);
      if (force || !artifactRef.current) {
        closeImmediate();
        return;
      }
      // Prevented means "not closed yet": it closes later if the person agrees to discard their edits.
      let closed = false;
      artifactRef.current.ifDiscardable(() => {
        closed = true;
        closeImmediate();
      });
      if (!closed) ev.preventDefault();
    };
    window.addEventListener(CLOSE_EVIDENCE_EVENT, onCloseEvent);
    return () => {
      window.removeEventListener(CLOSE_EVIDENCE_EVENT, onCloseEvent);
    };
  }, [closeImmediate]);

  useEffect(() => {
    if (!opened || escapeDisabled) return;
    // Capture phase: Escape closes this panel (unless a modal above it such as DiffDrawer or ⌘K is open).
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (diffReq || lineageReq) return;
      if (document.querySelector(".artifact-drawer.is-full")) return; // Escape leaves full screen first
      if (e.target instanceof Element && e.target.closest(".office-canvas")) return;
      e.preventDefault();
      e.stopPropagation();
      close();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [opened, escapeDisabled, diffReq, lineageReq, close]);

  const file = opened ? fileOf(opened.evidence) : null;
  const [shown, setShown] = useState<string | null>(null);
  useEffect(() => {
    setShown(file);
    setJumpPage(null);
  }, [file, opened]);

  const isTargetFile = shown === file || !shown;
  const initialFocusAnchor = useMemo(
    () => (opened && isTargetFile ? (opened.anchor ?? cellAnchorOf(opened.evidence)) : null),
    [opened, isTargetFile],
  );
  const initialOrd = useMemo(
    () => (opened && isTargetFile ? ordOf(opened.evidence) : null),
    [opened, isTargetFile],
  );

  const citation = useMemo(
    () =>
      opened && !file
        ? {
            source: { server: opened.evidence.server, object_ref: opened.evidence.object_ref },
            messageId: opened.context.messageId,
            taskId: opened.evidence.task_id,
            quote: opened.evidence.quote,
          }
        : null,
    [opened, file],
  );

  const panelSpaceContext = useMemo(
    () => ({ spaceId: opened?.context.spaceId ?? "", me }),
    [opened?.context.spaceId, me],
  );

  const panelBody = opened && (
    <>
      <Suspense fallback={<div className="lbl evidence-loading">Opening the source…</div>}>
        {citation ? (
          <CitationDrawer
            target={citation}
            onClose={closeImmediate}
            onOpenLineage={(messageId) => setLineageReq({ messageId })}
            onOpenArtifact={(artifactId, opts) =>
              open(
                {
                  server: "room_files",
                  object_ref: opts?.ord != null ? `${artifactId}#${opts.ord}` : artifactId,
                  artifact_id: artifactId,
                  page: opts?.page ?? null,
                  ...(opts?.highlight ? { quote: opts.highlight } : {}),
                },
                opened.context,
                opts?.anchor,
              )
            }
          />
        ) : (
          <ArtifactDrawer
            ref={artifactRef}
            spaceId={opened.context.spaceId}
            me={me}
            artifactId={shown ?? file!}
            initialPage={jumpPage ?? (isTargetFile ? (opened.evidence.page ?? null) : null)}
            initialOrd={jumpPage == null ? initialOrd : null}
            initialFocusAnchor={jumpPage == null ? initialFocusAnchor : null}
            highlight={jumpPage == null && isTargetFile ? (opened.evidence.quote ?? null) : null}
            escapeDisabled
            layout="panel"
            onClose={closeImmediate}
            onSelectArtifact={(id) => {
              setJumpPage(null);
              setShown(id);
            }}
            onCompareVersions={({ leftId, rightId }) =>
              setDiffReq({ kind: "artifacts", spaceId: opened.context.spaceId, leftId, rightId })
            }
            onShowDiffResult={(result) => setDiffReq({ kind: "inline", result })}
            onLineage={(id) => setLineageReq({ artifactId: id })}
          />
        )}
      </Suspense>
      {diffReq && (
        <div className="evidence-modal-layer">
          <Suspense fallback={null}>
            <DiffDrawer
              request={diffReq}
              onClose={() => setDiffReq(null)}
              onOpenFile={({ artifactId, page }) => {
                setDiffReq(null);
                setShown(artifactId);
                setJumpPage(page ?? null);
              }}
            />
          </Suspense>
        </div>
      )}
      {lineageReq && (
        <div className="evidence-modal-layer">
          <Suspense fallback={null}>
            <LineageModal
              artifactId={lineageReq.artifactId}
              messageId={lineageReq.messageId}
              onClose={() => setLineageReq(null)}
            />
          </Suspense>
        </div>
      )}
    </>
  );

  return (
    <OpenEvidence.Provider value={open}>
      {children}
      {opened && (
        <SpaceContext value={panelSpaceContext}>
          {opened.overDialog ? (
            <Dialog.Root open modal={false} onOpenChange={(next) => { if (!next) close(); }}>
              <Dialog.Portal>
                <Dialog.Content
                  className="evidence-panel outline-none"
                  aria-label="Source"
                  aria-describedby={undefined}
                  data-testid="evidence-panel"
                  onWheel={(e) => e.stopPropagation()}
                  onTouchMove={(e) => e.stopPropagation()}
                  onPointerDownOutside={(e) => e.preventDefault()}
                  onInteractOutside={(e) => e.preventDefault()}
                  onFocusOutside={(e) => e.preventDefault()}
                  onEscapeKeyDown={(e) => {
                    if (
                      escapeDisabled ||
                      diffReq ||
                      lineageReq ||
                      document.querySelector(".artifact-drawer.is-full") ||
                      (e.target instanceof Element && e.target.closest(".office-canvas"))
                    ) {
                      e.preventDefault();
                    }
                  }}
                >
                  <Dialog.Title className="sr-only">Source</Dialog.Title>
                  {panelBody}
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>
          ) : (
            <div
              className="evidence-panel"
              role="dialog"
              aria-label="Source"
              data-testid="evidence-panel"
              onWheel={(e) => e.stopPropagation()}
              onTouchMove={(e) => e.stopPropagation()}
            >
              {panelBody}
            </div>
          )}
        </SpaceContext>
      )}
    </OpenEvidence.Provider>
  );
}

/** A small button that says where a figure came from and opens it. */
export function EvidenceLink({
  evidence,
  context,
  label,
  className,
}: {
  evidence: EvidenceRef;
  context: EvidenceContext;
  label?: string;
  className?: string;
}) {
  const open = useOpenEvidence();
  const text = label ?? evidenceLabel(evidence);
  return (
    <button
      type="button"
      className={cn("evidence-link", className)}
      title={evidence.quote ? `“${evidence.quote}”` : text}
      onClick={(e) => {
        e.stopPropagation();
        open(evidence, context);
      }}
    >
      <Quote size={11} aria-hidden />
      {text}
    </button>
  );
}
