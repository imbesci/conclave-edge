import { CitationDrawer } from "@/components/viewers/citation/CitationDrawer";
import type { RoomCitationDrawerProps } from "./room-types";

export function RoomCitationDrawer({
  citationTarget,
  panels,
  openArtifact,
  closeCitation,
}: RoomCitationDrawerProps) {
  const { setCitationTarget, setLineageReq, returnThreadRef } = panels;

  return (
    <CitationDrawer
      target={citationTarget}
      onClose={closeCitation}
      onOpenArtifact={(id, opts) =>
        openArtifact(id, opts?.page, opts?.highlight, opts?.ord, {
          anchor: opts?.anchor,
          fromThread: returnThreadRef.current,
        })
      }
      onOpenLineage={(mid) => {
        returnThreadRef.current = null;
        setCitationTarget(null);
        setLineageReq({ messageId: mid });
      }}
    />
  );
}
