import type { EvidenceRef } from "@/lib/api";
import type { ReviewAnchor } from "@/lib/review/review-types";
import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";
import type { ArtifactDrawerHandle } from "../artifact/artifact-drawer-props";
import type { DiffRequest } from "../diff/diff-types";
import { fileOf } from "./evidence-viewer-helpers";
import type { Opened, EvidenceContext } from "./evidence-viewer-types";

export const ArtifactDrawer = lazy(() =>
  import("../artifact/ArtifactDrawer").then((m) => ({ default: m.ArtifactDrawer })),
);
export const CitationDrawer = lazy(() =>
  import("../citation/CitationDrawer").then((m) => ({ default: m.CitationDrawer })),
);
export const DiffDrawer = lazy(() => import("../diff/DiffDrawer").then((m) => ({ default: m.DiffDrawer })));
export const LineageModal = lazy(() =>
  import("../lineage/LineageModal").then((m) => ({ default: m.LineageModal })),
);
export function ordOf(e: EvidenceRef): number | null {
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
export function cellAnchorOf(e: EvidenceRef): ReviewAnchor | null {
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
type UseEvidencePanelBodyOptions = {
  me: string;
  escapeDisabled: boolean;
  opened: Opened | null;
  jumpPage: number | null;
  setJumpPage: Dispatch<SetStateAction<number | null>>;
  artifactRef: RefObject<ArtifactDrawerHandle | null>;
  diffReq: DiffRequest | null;
  setDiffReq: Dispatch<SetStateAction<DiffRequest | null>>;
  lineageReq: { artifactId?: string; messageId?: string } | null;
  setLineageReq: Dispatch<SetStateAction<{ artifactId?: string; messageId?: string } | null>>;
  open: (evidence: EvidenceRef, context: EvidenceContext, anchor?: ReviewAnchor | null) => void;
  closeImmediate: () => void;
  close: () => void;
};
type UseEvidenceFileOptions = {
  me: string;
  escapeDisabled: boolean;
  opened: Opened | null;
  setJumpPage: Dispatch<SetStateAction<number | null>>;
  diffReq: DiffRequest | null;
  lineageReq: { artifactId?: string; messageId?: string } | null;
  close: () => void;
};

function useEvidenceFile({
  me,
  escapeDisabled,
  opened,
  setJumpPage,
  diffReq,
  lineageReq,
  close,
}: UseEvidenceFileOptions) {
  useEffect(() => {
    if (!opened || escapeDisabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (diffReq || lineageReq) return;
      if (document.querySelector(".artifact-drawer.is-full")) return;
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
  return { file, shown, setShown, isTargetFile, initialFocusAnchor, initialOrd, citation, panelSpaceContext };
}

type EvidenceContentProps = {
  me: string;
  opened: Opened;
  jumpPage: number | null;
  setJumpPage: Dispatch<SetStateAction<number | null>>;
  artifactRef: RefObject<ArtifactDrawerHandle | null>;
  setDiffReq: Dispatch<SetStateAction<DiffRequest | null>>;
  setLineageReq: Dispatch<SetStateAction<{ artifactId?: string; messageId?: string } | null>>;
  open: (evidence: EvidenceRef, context: EvidenceContext, anchor?: ReviewAnchor | null) => void;
  closeImmediate: () => void;
  file: string | null;
  shown: string | null;
  setShown: Dispatch<SetStateAction<string | null>>;
  isTargetFile: boolean;
  initialFocusAnchor: ReviewAnchor | null;
  initialOrd: number | null;
  citation: {
    source: { server: string; object_ref: string };
    messageId: string | null | undefined;
    taskId: string | null | undefined;
    quote: string | undefined;
  } | null;
};

function EvidenceContent({
  me,
  opened,
  jumpPage,
  setJumpPage,
  artifactRef,
  setDiffReq,
  setLineageReq,
  open,
  closeImmediate,
  file,
  shown,
  setShown,
  isTargetFile,
  initialFocusAnchor,
  initialOrd,
  citation,
}: EvidenceContentProps) {
  return (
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
  );
}

export function useEvidencePanelBody({
  me,
  escapeDisabled,
  opened,
  jumpPage,
  setJumpPage,
  artifactRef,
  diffReq,
  setDiffReq,
  lineageReq,
  setLineageReq,
  open,
  closeImmediate,
  close,
}: UseEvidencePanelBodyOptions) {
  const { file, shown, setShown, isTargetFile, initialFocusAnchor, initialOrd, citation, panelSpaceContext } =
    useEvidenceFile({ me, escapeDisabled, opened, setJumpPage, diffReq, lineageReq, close });
  const panelBody = opened && (
    <>
      <EvidenceContent
        me={me}
        opened={opened}
        jumpPage={jumpPage}
        setJumpPage={setJumpPage}
        artifactRef={artifactRef}
        setDiffReq={setDiffReq}
        setLineageReq={setLineageReq}
        open={open}
        closeImmediate={closeImmediate}
        file={file}
        shown={shown}
        setShown={setShown}
        isTargetFile={isTargetFile}
        initialFocusAnchor={initialFocusAnchor}
        initialOrd={initialOrd}
        citation={citation}
      />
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
  return { panelSpaceContext, panelBody };
}
