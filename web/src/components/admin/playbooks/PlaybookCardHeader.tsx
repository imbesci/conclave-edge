import { Button } from "@/components/ui/Button";
import { type Playbook, type PlaybookRun, api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { ChevronDown, ChevronRight } from "lucide-react";
import { AdminCardHeader } from "../shared/AdminCardHeader";

export const PLAYBOOK_ACCESS: Record<string, string> = {
  researcher: "Search and read",
  analyst: "Sandbox and files",
  lead: "All tools",
  reviewer: "Read only",
};
type PlaybookCardHeaderProps = {
  openEdit: (pb: Playbook) => void;
  runOp: (id: string, op: () => Promise<unknown>, okMsg: string, errMsg: string) => Promise<void>;
  loadingRunsId: string | null;
  toggleRuns: (pb: Playbook) => Promise<void>;
  pb: Playbook;
  paused: boolean;
  runs: PlaybookRun[];
  isBusy: boolean;
};
export function PlaybookCardHeader({
  openEdit,
  runOp,
  loadingRunsId,
  toggleRuns,
  pb,
  paused,
  runs,
  isBusy,
}: PlaybookCardHeaderProps) {
  return (
    <AdminCardHeader
      title={pb.name}
      badges={
        <>
          <span className={cn("state lbl", !paused && pb.schedule_cron && "is-ok")}>
            {paused ? "Paused" : pb.schedule_cron ? "Scheduled" : "Manual"}
          </span>
          <span className="lbl">
            {[PLAYBOOK_ACCESS[pb.role] ?? pb.role, pb.division_id].filter(Boolean).join(" · ")}
          </span>
        </>
      }
      subtitle={pb.description || undefined}
      actions={
        <>
          <Button size="sm" variant="ghost" onClick={() => void toggleRuns(pb)}>
            {runs ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            {loadingRunsId === pb.playbook_id ? "Loading…" : "Runs"}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={isBusy}
            onClick={() =>
              void runOp(
                pb.playbook_id,
                () => api.runPlaybook(pb.playbook_id, pb.space_id ?? undefined),
                `Started "${pb.name}"`,
                "Could not start playbook",
              )
            }
          >
            Run now
          </Button>
          {pb.schedule_cron && (
            <>
              <Button
                size="sm"
                variant="ghost"
                disabled={isBusy}
                title="Trigger Temporal schedule immediately"
                onClick={() =>
                  void runOp(
                    pb.playbook_id,
                    () => api.triggerPlaybookSchedule(pb.playbook_id),
                    `Triggered scheduled run for "${pb.name}"`,
                    "Could not trigger schedule",
                  )
                }
              >
                Trigger
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={isBusy}
                onClick={() =>
                  void runOp(
                    pb.playbook_id,
                    () => api.togglePlaybookSchedule(pb.playbook_id, !pb.schedule_enabled),
                    pb.schedule_enabled ? `Paused "${pb.name}"` : `Enabled "${pb.name}"`,
                    "Could not toggle schedule",
                  )
                }
              >
                {pb.schedule_enabled ? "Pause" : "Enable"}
              </Button>
            </>
          )}
          <Button size="sm" variant="ghost" onClick={() => openEdit(pb)}>
            Edit
          </Button>
        </>
      }
    />
  );
}
