import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Quote } from "lucide-react";

import type { EvidenceRef } from "@/lib/api";
import { cn } from "@/lib/utils";

import "./evidence.css";

const ArtifactDrawer = lazy(() => import("./ArtifactDrawer").then((m) => ({ default: m.ArtifactDrawer })));
const CitationDrawer = lazy(() => import("./CitationDrawer").then((m) => ({ default: m.CitationDrawer })));

/** Where the reader is when they open a source: the room decides access, the message or run narrows the search. */
export type EvidenceContext = { spaceId: string; messageId?: string | null };

type Opened = { evidence: EvidenceRef; context: EvidenceContext };

const OpenEvidence = createContext<(evidence: EvidenceRef, context: EvidenceContext) => void>(() => {});

/** Opens the exact page, cell or record behind a figure, from any page. Access is checked again when it opens. */
export const useOpenEvidence = () => useContext(OpenEvidence);

function fileOf(e: EvidenceRef): string | null {
  if (e.artifact_id) return e.artifact_id;
  if ((e.server === "room_files" || e.server === "artifacts") && e.object_ref.startsWith("art_"))
    return e.object_ref.split("#")[0]!;
  return null;
}

/** "Page 12", "Debt!B7", or the record's id: enough to say where a link goes. */
export function evidenceLabel(e: EvidenceRef): string {
  if (e.cell) return e.sheet ? `${e.sheet}!${e.cell}` : e.cell;
  if (e.sheet) return e.sheet;
  if (e.page) return `Page ${e.page}`;
  return fileOf(e) ? "Open file" : e.object_ref;
}

export function EvidenceProvider({ children }: { children: ReactNode }) {
  const [opened, setOpened] = useState<Opened | null>(null);
  const open = useCallback(
    (evidence: EvidenceRef, context: EvidenceContext) => setOpened({ evidence, context }),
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
                initialPage={shown === file || !shown ? (opened.evidence.page ?? null) : null}
                highlight={opened.evidence.quote}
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
