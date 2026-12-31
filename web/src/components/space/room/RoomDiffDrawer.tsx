import { DiffDrawer } from "@/components/viewers/diff/DiffDrawer";
import type { RoomDiffDrawerProps } from "./room-types";

export function RoomDiffDrawer({ diffReq, setDiffReq, openArtifact, openCitation }: RoomDiffDrawerProps) {
  return (
    <DiffDrawer
      request={diffReq}
      onClose={() => setDiffReq(null)}
      onOpenFile={({ artifactId, page }) => {
        setDiffReq(null);
        openArtifact(artifactId, page);
      }}
      onInspectCitation={(t) => {
        setDiffReq(null);
        openCitation({
          source: t.source,
          messageId: t.messageId,
          taskId: t.taskId,
        });
      }}
    />
  );
}
