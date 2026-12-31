import { Button } from "@/components/ui/Button";
import type { ArtifactComment } from "@/lib/api";
import type { ArtifactReview } from "@/lib/review/review-types";
import { cn } from "@/lib/utils";
import { Sparkles } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";

type CommentFiltersProps = {
  comments: ArtifactComment[];
  closed: boolean | undefined;
  openComments: ArtifactComment[];
  resolvedComments: ArtifactComment[];
  filter: "open" | "resolved" | "all";
  setFilter: Dispatch<SetStateAction<"open" | "resolved" | "all">>;
  checkedIds: Set<string>;
  activeReview: ArtifactReview | null;
  canApply: boolean;
  toggleAllOpen: () => void;
  applyOpen: boolean;
  setApplyOpen: Dispatch<SetStateAction<boolean>>;
};
export function CommentFilters({
  comments,
  closed,
  openComments,
  resolvedComments,
  filter,
  setFilter,
  checkedIds,
  activeReview,
  canApply,
  toggleAllOpen,
  applyOpen,
  setApplyOpen,
}: CommentFiltersProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="tab-strip compact">
        {(
          [
            ["all", `All (${comments.length})`],
            ["open", `Open (${openComments.length})`],
            ["resolved", `Resolved (${resolvedComments.length})`],
          ] as const
        ).map(([id, lbl]) => (
          <button key={id} type="button" className={cn(filter === id && "on")} onClick={() => setFilter(id)}>
            {lbl}
          </button>
        ))}
      </div>

      {!closed && openComments.length > 0 && canApply && (
        <div className="flex items-center gap-1.5">
          <button type="button" className="link-btn" onClick={toggleAllOpen}>
            {checkedIds.size === openComments.length ? "Clear ticks" : "Tick all open"}
          </button>
          <Button
            size="sm"
            variant={applyOpen ? "accent" : "outline"}
            disabled={Boolean(activeReview)}
            onClick={() => setApplyOpen((o) => !o)}
            data-testid="apply-comments-toggle"
          >
            <Sparkles size={12} />
            Apply comments{checkedIds.size > 0 ? ` (${checkedIds.size})` : ""}
          </Button>
        </div>
      )}
    </div>
  );
}
