import { Badge } from "@/components/ui/Badge";
import type { SpaceDetail, Artifact } from "@/lib/api";
import type { FileTextState, RoomFileItem } from "@/lib/grids/grid-types";
import { formatBytes } from "@/lib/format/figures";
import { schedulePrefetchDocument } from "@/lib/files/viewer-preload";
import { Code2, FileText, Loader2 } from "lucide-react";
import type { RefObject } from "react";

export function fileKind(name: string, kind: string): string {
  const ext = /\.([a-z0-9]{2,5})$/i.exec(name)?.[1];
  return ext ? ext.toUpperCase() : kind;
}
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
type AsideFileRowProps = {
  onOpenArtifact: (artifactId: string) => void;
  onAttachArtifactToSandbox: (artifact: Artifact) => void;
  closed: boolean;
  canSandboxPython: boolean;
  f: Artifact;
  rf: RoomFileItem | undefined;
  state: FileTextState | undefined;
  ext: string;
  startHoverPrefetch: () => void;
  cancelHoverPrefetch: (abortInflight?: boolean) => void;
};

function AsideFileRow({
  onOpenArtifact,
  onAttachArtifactToSandbox,
  closed,
  canSandboxPython,
  f,
  rf,
  state,
  ext,
  startHoverPrefetch,
  cancelHoverPrefetch,
}: AsideFileRowProps) {
  return (
    <div className="sidecard-file-row">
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
}

export function useFileRow({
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
      <AsideFileRow
        key={f.artifact_id}
        onOpenArtifact={onOpenArtifact}
        onAttachArtifactToSandbox={onAttachArtifactToSandbox}
        closed={closed}
        canSandboxPython={canSandboxPython}
        f={f}
        rf={rf}
        state={state}
        ext={ext}
        startHoverPrefetch={startHoverPrefetch}
        cancelHoverPrefetch={cancelHoverPrefetch}
      />
    );
  };
  return renderFileRow;
}
