import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import type { TrackedChange } from "@/lib/review/review-types";
import { cn } from "@/lib/utils";
import { dateTime } from "@/lib/format/times";
import { Check, X } from "lucide-react";

type TrackedChangeRowProps = {
  closed: boolean | undefined;
  setChoice: (id: string, choice: "accept" | "reject") => void;
  busy: boolean;
  ch: TrackedChange;
  choice: "accept" | "reject";
};

export function TrackedChangeRow({ closed, setChoice, busy, ch, choice }: TrackedChangeRowProps) {
  return (
    <div
      className={cn(
        "flex flex-col gap-1.5 rounded-[10px] border bg-[var(--card)] px-3 py-2.5",
        choice === "accept"
          ? "border-[var(--ok)]"
          : choice === "reject"
            ? "border-[var(--alert-ink)]"
            : "border-[var(--line)]",
      )}
      data-testid={`tracked-change-${ch.id}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <strong className="text-[12.5px]">{ch.place || "Document"}</strong>
          <Badge variant="outline">
            {ch.kind === "replace"
              ? "Replace"
              : ch.kind === "insert"
                ? "Insert"
                : ch.kind === "delete"
                  ? "Delete"
                  : "Formatting"}
          </Badge>
          {ch.author && <span className="lbl">{ch.author}</span>}
          {ch.date && <span className="lbl">{dateTime(ch.date)}</span>}
        </div>

        {!closed && (
          <div className="flex items-center gap-1">
            <Button
              size="sm"
              variant={choice === "accept" ? "accent" : "outline"}
              disabled={busy}
              onClick={() => setChoice(ch.id, "accept")}
            >
              <Check size={12} />
              Accept
            </Button>
            <Button
              size="sm"
              variant={choice === "reject" ? "destructive" : "outline"}
              disabled={busy}
              onClick={() => setChoice(ch.id, "reject")}
            >
              <X size={12} />
              Reject
            </Button>
          </div>
        )}
      </div>

      {ch.kind !== "format" ? (
        <div className="rounded-md bg-[var(--panel)] px-[9px] py-1.5 text-[13px] leading-[1.55] [overflow-wrap:anywhere]">
          {ch.lead && <span className="lbl">{ch.lead}</span>}
          {ch.before && (
            <span className="rounded-[3px] bg-[rgba(225,29,72,0.1)] px-[3px] text-[var(--alert-ink)] line-through">
              {ch.before}
            </span>
          )}
          {ch.before && ch.after && " "}
          {ch.after && (
            <span className="rounded-[3px] bg-[rgba(5,150,105,0.12)] px-[3px] font-medium text-[var(--ok)]">
              {ch.after}
            </span>
          )}
          {ch.trail && <span className="lbl">{ch.trail}</span>}
        </div>
      ) : (
        <div className="lbl">Formatting change</div>
      )}
    </div>
  );
}
