import type { CitationTarget, Located } from "@/lib/citations/cite-locate";
import type { OpenAt } from "./citation-types";
import { AddToHome } from "@/components/board/widgets/AddToHome";
import { Button } from "@/components/ui/Button";
import { ReportCitationAction } from "@/components/verification/artifact/ReportCitationAction";
import type { CitationEvidence } from "@/lib/api";
import { dateTime } from "@/lib/format/times";
import { LayoutGrid } from "lucide-react";
import type { RefObject } from "react";

export const openAt = (at: Located): OpenAt => ({
  page: at.page,
  highlight: at.quote,
  ord: at.ord,
  anchor: at.anchor,
});
type CitationActionsProps = {
  target: CitationTarget;
  onOpenLineage: ((messageId: string) => void) | undefined;
  onOpenArtifact: ((artifactId: string, opts?: OpenAt) => void) | undefined;
  hasHome: boolean;
  at: Located | undefined;
  cancelPrefetch: RefObject<((abort?: boolean) => void) | null>;
  prefetchFile: (on: boolean) => void;
  citation: CitationEvidence | undefined;
  evidence: Record<string, any>;
};
export function CitationActions({
  target,
  onOpenLineage,
  onOpenArtifact,
  hasHome,
  at,
  cancelPrefetch,
  prefetchFile,
  citation,
  evidence,
}: CitationActionsProps) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {target.artifactId && onOpenArtifact && (
        <Button
          size="sm"
          variant="outline"
          onMouseEnter={() => prefetchFile(true)}
          onMouseLeave={() => prefetchFile(false)}
          onClick={() => {
            cancelPrefetch.current?.(false);
            cancelPrefetch.current = null;
            onOpenArtifact(target.artifactId!, at ? openAt(at) : {});
          }}
        >
          Open file
        </Button>
      )}
      {hasHome && citation?.kind === "sql_aggregate" && evidence["query"] && (
        <AddToHome
          from={{
            object_ref: citation.object_ref,
            ...(target.messageId
              ? { message_id: target.messageId }
              : { task_id: target.taskId ?? citation.task_id }),
          }}
        >
          {(open) => (
            <Button size="sm" variant="outline" onClick={open}>
              <LayoutGrid size={13} /> Add to Home
            </Button>
          )}
        </AddToHome>
      )}
      {citation && target.messageId && (
        <ReportCitationAction
          messageId={target.messageId}
          server={citation.server}
          objectRef={citation.object_ref}
          quote={target.quote ?? at?.quote}
        />
      )}
      {target.messageId && onOpenLineage && (
        <button className="verif-quiet-btn" type="button" onClick={() => onOpenLineage(target.messageId!)}>
          How it was made
        </button>
      )}
      {citation && (
        <span className="lbl ml-auto" title={citation.space_name}>
          Read {dateTime(citation.read_at)}
        </span>
      )}
    </div>
  );
}
