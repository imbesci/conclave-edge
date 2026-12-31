import type { ArtifactDrawerHandle } from "@/components/viewers/artifact/artifact-drawer-props";
import type { GridEvidenceItem } from "@/lib/grids/grid-types";
import type { ReviewAnchor } from "@/lib/review/review-types";
import { SpaceContext } from "@/lib/rooms/space-context";
import { lazy, Suspense, useMemo, useRef, useState } from "react";

export const ArtifactDrawer = lazy(() =>
  import("../../viewers/artifact/ArtifactDrawer").then((m) => ({ default: m.ArtifactDrawer })),
);
export function FilePane({
  drawerRef,
  me,
  spaceId,
  artifactId,
  evidence,
  ready,
}: {
  drawerRef: React.RefObject<ArtifactDrawerHandle | null>;
  me: string;
  spaceId: string;
  artifactId: string;
  evidence: GridEvidenceItem | null;
  ready: boolean;
}) {
  const [shown, setShown] = useState(artifactId);
  const keptRef = useRef<GridEvidenceItem | null>(null);
  const everRef = useRef(false);
  if (ready) {
    if (evidence) keptRef.current = evidence;
    everRef.current = true;
  }
  const at = keptRef.current;
  const anchor = useMemo<ReviewAnchor | null>(
    () =>
      at?.cell || at?.sheet
        ? {
            kind: "cell",
            ...(at.sheet ? { sheet: at.sheet } : {}),
            range: at.cell ?? "",
            ...(at.quote ? { quote: at.quote } : {}),
          }
        : null,
    [at],
  );
  const context = useMemo(() => ({ spaceId, me }), [spaceId, me]);
  if (!everRef.current) return <div className="lbl p-6">Opening the document…</div>;
  return (
    <SpaceContext value={context}>
      <Suspense fallback={<div className="lbl p-6">Opening the document…</div>}>
        <ArtifactDrawer
          ref={drawerRef}
          layout="embedded"
          escapeDisabled
          spaceId={spaceId}
          me={me}
          artifactId={shown}
          initialPage={at?.page ?? null}
          initialFocusAnchor={anchor}
          highlight={at?.quote ?? null}
          onClose={() => undefined}
          onSelectArtifact={setShown}
        />
      </Suspense>
    </SpaceContext>
  );
}
