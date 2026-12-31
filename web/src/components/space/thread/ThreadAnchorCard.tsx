import { Avatar } from "@/components/ui/Avatar";
import { type SourceRef, Markdown } from "@/components/viewers/markdown/Markdown";
import type { Message } from "@/lib/api";
import { calculationsOf } from "@/lib/runs/calculations";
import { startOf as shortenAnswer } from "@/lib/citations/figures";
import { time } from "@/lib/format/times";
import { ChevronDown, ChevronRight, Sparkles } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { HouseFigureNotes } from "../feed/CalculationProof";

type ThreadAnchorCardProps = {
  rootMessage: Message;
  rootText: string;
  rootAuthorName: string;
  rootExpanded: boolean;
  setRootExpanded: Dispatch<SetStateAction<boolean>>;
  isLongRoot: boolean;
  rootRef: (id: string) => SourceRef | null;
};
export function ThreadAnchorCard({
  rootMessage,
  rootText,
  rootAuthorName,
  rootExpanded,
  setRootExpanded,
  isLongRoot,
  rootRef,
}: ThreadAnchorCardProps) {
  return (
    <div className="thread-anchor-card">
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 6,
          marginBottom: 6,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
          {rootMessage.kind === "agent" ? (
            <span className="ai-avatar" style={{ width: 20, height: 20 }}>
              <Sparkles size={11} />
            </span>
          ) : (
            <Avatar pid={rootMessage.author} name={rootAuthorName} />
          )}
          <strong className="truncate" style={{ fontSize: 12.5 }}>
            {rootAuthorName}
          </strong>
          <span className="lbl">{time(rootMessage.created_at)}</span>
        </div>
        {isLongRoot && (
          <button
            type="button"
            className="link-btn"
            style={{ fontSize: 11, display: "inline-flex", alignItems: "center", gap: 2 }}
            onClick={() => setRootExpanded((v) => !v)}
          >
            {rootExpanded ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
            {rootExpanded ? "Collapse" : "Full"}
          </button>
        )}
      </div>
      <div style={{ fontSize: 12.5 }}>
        <Markdown
          content={isLongRoot && !rootExpanded ? shortenAnswer(rootText, 240) : rootText}
          refs={rootMessage.kind === "agent" ? rootRef : undefined}
          hideIds={rootMessage.kind === "agent"}
        />
        <HouseFigureNotes figures={calculationsOf(rootMessage.body).figures} />
      </div>
    </div>
  );
}
