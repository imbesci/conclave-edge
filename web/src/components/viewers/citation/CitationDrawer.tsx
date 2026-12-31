import { X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { type CitationEvidence } from "@/lib/api";
import {
  locateCitation,
  passageOrd,
  placeOf,
  type CitationTarget,
  type Located,
} from "@/lib/citations/cite-locate";
import { useFeature } from "@/lib/account/feature-flags";
import { useSpace } from "@/lib/rooms/space-context";
import { sourceLabel } from "@/lib/format/grouped-citations";
import { schedulePrefetchDocument } from "@/lib/files/viewer-preload";
import { Button } from "@/components/ui/Button";
import "../../verification/verification.css";
import type { OpenAt } from "./citation-types";
import { CitationActions } from "./CitationActions";
import { CitationBody } from "./CitationBody";

export type { CitationTarget };

type CitationDrawerProps = {
  target: CitationTarget;
  onClose: () => void;
  onOpenLineage?: (messageId: string) => void;
  onOpenArtifact?: (artifactId: string, opts?: OpenAt) => void;
};

function useCitationPassages(target: CitationTarget) {
  const { spaceId } = useSpace();
  const hasHome = useFeature("board");
  const [step, setStep] = useState<{ target: CitationTarget; ref: string } | null>(null);
  const wanted = useMemo<CitationTarget>(() => {
    const source =
      step?.target === target ? target.allSources?.find((s) => s.object_ref === step.ref) : undefined;
    return source ? { ...target, source, allSources: undefined } : target;
  }, [target, step]);
  const [at, setAt] = useState<Located | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);
  useEffect(() => {
    let live = true;
    setError(undefined);
    locateCitation(wanted).then(
      (found) => live && setAt(found),
      (err: Error) => {
        if (!live) return;
        setAt(undefined);
        setError(err.message || "You can't open this source.");
      },
    );
    return () => {
      live = false;
    };
  }, [wanted]);
  const passageRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = passageRef.current;
    const mark = box?.querySelector<HTMLElement>("mark");
    if (!box) return;
    box.scrollTop = mark ? Math.max(0, mark.offsetTop - Math.round(box.clientHeight * 0.3)) : 0;
  }, [at]);
  const passages = useMemo(
    () =>
      (target.allSources ?? [])
        .filter((s) => passageOrd(s.object_ref) !== null)
        .sort((a, b) => passageOrd(a.object_ref)! - passageOrd(b.object_ref)!),
    [target.allSources],
  );
  const here = at ? passages.findIndex((s) => s.object_ref === at.source.object_ref) : -1;
  const cancelPrefetch = useRef<((abort?: boolean) => void) | null>(null);
  useEffect(() => () => cancelPrefetch.current?.(true), []);
  const prefetchFile = (on: boolean) => {
    cancelPrefetch.current?.(true);
    cancelPrefetch.current =
      on && spaceId && target.artifactId
        ? schedulePrefetchDocument(spaceId, target.artifactId, { name: target.label })
        : null;
  };
  return { hasHome, setStep, at, error, passageRef, passages, here, cancelPrefetch, prefetchFile };
}

export function CitationDrawer({ target, onClose, onOpenLineage, onOpenArtifact }: CitationDrawerProps) {
  const { hasHome, setStep, at, error, passageRef, passages, here, cancelPrefetch, prefetchFile } =
    useCitationPassages(target);
  const citation: CitationEvidence | undefined = at?.citation;
  const evidence = citation?.evidence ?? {};
  const text = String(evidence["text"] ?? "");
  const isMemory = citation?.kind === "memory" || citation?.server === "memory";
  const place = at ? placeOf(at) : "";
  const about = [evidence["client"], evidence["date"]].filter(Boolean).join(" · ");
  return (
    <aside
      className="drawer wide cite-panel"
      data-testid="conclave-citation-drawer"
      role="dialog"
      aria-label="Source"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="lbl">Source</div>
          <h2 className="m-0 text-[15px] font-semibold leading-snug [overflow-wrap:anywhere]">
            {target.label || citation?.title || sourceLabel(target.source)}
          </h2>
          {(place || about) && <div className="lbl mt-0.5">{[place, about].filter(Boolean).join(" · ")}</div>}
        </div>
        <Button size="icon" variant="ghost" aria-label="Close" onClick={onClose}>
          <X size={15} />
        </Button>
      </div>

      {error ? (
        <div className="alert-box" role="alert">
          <b>This source can&apos;t be shown</b>
          <div className="mt-1">{error}</div>
        </div>
      ) : !citation ? (
        <div className="lbl">Finding the passage…</div>
      ) : (
        <CitationBody
          target={target}
          onClose={onClose}
          setStep={setStep}
          at={at}
          passageRef={passageRef}
          passages={passages}
          here={here}
          citation={citation}
          evidence={evidence}
          text={text}
          isMemory={isMemory}
        />
      )}

      <CitationActions
        target={target}
        onOpenLineage={onOpenLineage}
        onOpenArtifact={onOpenArtifact}
        hasHome={hasHome}
        at={at}
        cancelPrefetch={cancelPrefetch}
        prefetchFile={prefetchFile}
        citation={citation}
        evidence={evidence}
      />
    </aside>
  );
}
