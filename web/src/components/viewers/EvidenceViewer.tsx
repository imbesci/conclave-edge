import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Quote } from "lucide-react";

import type { EvidenceRef } from "@/lib/api";
import type { ReviewAnchor } from "@/lib/review";
import { cn } from "@/lib/utils";

import "./evidence.css";

const ArtifactDrawer = lazy(() => import("./ArtifactDrawer").then((m) => ({ default: m.ArtifactDrawer })));
const CitationDrawer = lazy(() => import("./CitationDrawer").then((m) => ({ default: m.CitationDrawer })));

/** Where the reader is when they open a source: the room decides access, the message or run narrows the search. */
export type EvidenceContext = { spaceId: string; messageId?: string | null };

type Opened = { evidence: EvidenceRef; context: EvidenceContext; seq: number };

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

export function EvidenceProvider({ children }: { children: ReactNode }) {
  const seqRef = useRef(0);
  const [opened, setOpened] = useState<Opened | null>(null);
  const open = useCallback(
    (evidence: EvidenceRef, context: EvidenceContext) =>
      setOpened({ evidence, context, seq: ++seqRef.current }),
    [],
  );
  const close = useCallback(() => setOpened(null), []);

  useEffect(() => {
    if (!opened) return;
    // Capture phase: Escape closes this panel, not whatever is open underneath it.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      e.stopPropagation();
      close();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [opened, close]);

  const file = opened ? fileOf(opened.evidence) : null;
  const [shown, setShown] = useState<string | null>(null);
  useEffect(() => setShown(file), [file, opened]);

  const isTargetFile = shown === file || !shown;
  const initialFocusAnchor = useMemo(
    () => (opened && isTargetFile ? cellAnchorOf(opened.evidence) : null),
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

  return (
    <OpenEvidence.Provider value={open}>
      {children}
      {opened && (
        <div className="evidence-panel" role="dialog" aria-label="Source" data-testid="evidence-panel">
          <Suspense fallback={<div className="lbl evidence-loading">Opening the source…</div>}>
            {citation ? (
              <CitationDrawer target={citation} onClose={close} />
            ) : (
              <ArtifactDrawer
                spaceId={opened.context.spaceId}
                artifactId={shown ?? file!}
                initialPage={isTargetFile ? (opened.evidence.page ?? null) : null}
                initialOrd={initialOrd}
                initialFocusAnchor={initialFocusAnchor}
                highlight={isTargetFile ? (opened.evidence.quote ?? null) : null}
                escapeDisabled
                onClose={close}
                onSelectArtifact={setShown}
              />
            )}
          </Suspense>
        </div>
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
