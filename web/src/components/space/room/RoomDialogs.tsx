import type { SpaceDetail } from "@/lib/api";
import type { CitationTarget } from "@/lib/citations/cite-locate";
import type { Message } from "@/lib/api";
import { lazy, Suspense } from "react";
import type { OpenArtifact } from "@/components/space/room/room-types";
import { SpaceInviteModal } from "../invite/SpaceInviteModal";
import { DivergeDialog } from "./DivergeDialog";
import { RoomDiffDrawer } from "./RoomDiffDrawer";
import type { usePanelState } from "./hooks/usePanelState";

const LineageModal = lazy(() =>
  import("../../viewers/lineage/LineageModal").then((m) => ({ default: m.LineageModal })),
);

type RoomDialogsProps = {
  space: SpaceDetail | undefined;
  panels: ReturnType<typeof usePanelState>;
  submitDiverge: (e: React.FormEvent) => Promise<void>;
  onInvited: () => void;
  openArtifact: OpenArtifact;
  openCitation: (target: CitationTarget, opts?: { fromThread?: Message | null }) => void;
};

export function RoomDialogs({
  space,
  panels,
  submitDiverge,
  onInvited,
  openArtifact,
  openCitation,
}: RoomDialogsProps) {
  const { divergeMessage, inviteOpen, setInviteOpen, diffReq, setDiffReq, lineageReq, setLineageReq } =
    panels;

  return (
    <>
      {divergeMessage && (
        <DivergeDialog
          space={space}
          divergeMessage={divergeMessage}
          panels={panels}
          submitDiverge={submitDiverge}
        />
      )}
      {inviteOpen && space && (
        <SpaceInviteModal space={space} onClose={() => setInviteOpen(false)} onInvited={onInvited} />
      )}
      {diffReq && (
        <RoomDiffDrawer
          diffReq={diffReq}
          setDiffReq={setDiffReq}
          openArtifact={openArtifact}
          openCitation={openCitation}
        />
      )}
      {lineageReq && (
        <Suspense fallback={null}>
          <LineageModal
            messageId={lineageReq.messageId}
            artifactId={lineageReq.artifactId}
            taskId={lineageReq.taskId}
            onClose={() => setLineageReq(null)}
          />
        </Suspense>
      )}
    </>
  );
}
