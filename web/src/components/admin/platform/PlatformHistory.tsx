import { Badge } from "@/components/ui/Badge";
import { dateTime } from "@/lib/format/times";
import { History } from "lucide-react";
import { AdminDetailsBox } from "../shared/AdminFields";
import type { PlatformHistoryProps } from "./platform-types";

export function PlatformHistory({ platformHistory }: PlatformHistoryProps) {
  return (
    <div className="mt-5">
      <AdminDetailsBox
        summary={
          <>
            <History size={14} />
            <span>Earlier changes ({platformHistory.length})</span>
          </>
        }
      >
        <div className="mt-2.5 flex flex-col gap-1.5">
          {platformHistory.slice(0, 15).map((h) => (
            <div
              key={h.version}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--line)] bg-[var(--card)] px-3 py-[9px] text-[12.5px]"
            >
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="lbl">{h.version}</span>
                <span className="min-w-0 [overflow-wrap:anywhere]">{h.reason || "No reason given"}</span>
                {h.actions_frozen && <Badge variant="destructive">Outgoing actions stopped</Badge>}
              </div>
              <span className="lbl">
                {h.changed_by || "system"}
                {h.created_at ? ` · ${dateTime(h.created_at)}` : ""}
              </span>
            </div>
          ))}
        </div>
      </AdminDetailsBox>
    </div>
  );
}
