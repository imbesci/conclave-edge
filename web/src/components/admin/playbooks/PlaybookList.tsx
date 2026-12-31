import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import type { DiffRequest } from "@/components/viewers/diff/diff-types";
import type { Space, ScheduleStatus, Playbook, PlaybookRun } from "@/lib/api";
import { dateTime } from "@/lib/format/times";
import { GitCompare } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { AdminShowMore, AdminSubRow } from "../shared/AdminRows";
import { AdminMetaGrid, AdminMetaItem } from "../shared/AdminMeta";
import { AdminCard } from "../shared/AdminCard";
import { PlaybookCardHeader } from "./PlaybookCardHeader";
import { PAGE_SIZE } from "./playbooks-constants";
import { isPlaybookPaused } from "./playbooks-helpers";

type PlaybookListProps = {
  spaces: Space[];
  onOpenDiff: (req: DiffRequest) => void;
  visibleLimit: number;
  setVisibleLimit: Dispatch<SetStateAction<number>>;
  scheduleByPlaybook: Map<string, ScheduleStatus>;
  filtered: Playbook[];
  shown: Playbook[];
  openEdit: (pb: Playbook) => void;
  busyId: string | null;
  runOp: (id: string, op: () => Promise<unknown>, okMsg: string, errMsg: string) => Promise<void>;
  expandedRuns: Record<string, PlaybookRun[]>;
  loadingRunsId: string | null;
  toggleRuns: (pb: Playbook) => Promise<void>;
};
type PlaybookCardProps = {
  onOpenDiff: (req: DiffRequest) => void;
  openEdit: (pb: Playbook) => void;
  runOp: (id: string, op: () => Promise<unknown>, okMsg: string, errMsg: string) => Promise<void>;
  loadingRunsId: string | null;
  toggleRuns: (pb: Playbook) => Promise<void>;
  pb: Playbook;
  paused: boolean;
  sched: ScheduleStatus | undefined;
  runs: PlaybookRun[];
  isBusy: boolean;
  spaceName: string | null;
};

function PlaybookCard({
  onOpenDiff,
  openEdit,
  runOp,
  loadingRunsId,
  toggleRuns,
  pb,
  paused,
  sched,
  runs,
  isBusy,
  spaceName,
}: PlaybookCardProps) {
  return (
    <AdminCard paused={paused}>
      <PlaybookCardHeader
        openEdit={openEdit}
        runOp={runOp}
        loadingRunsId={loadingRunsId}
        toggleRuns={toggleRuns}
        pb={pb}
        paused={paused}
        runs={runs}
        isBusy={isBusy}
      />
      <AdminMetaGrid>
        {pb.schedule_cron && (
          <AdminMetaItem label="Schedule">
            <span className="inline-flex items-center gap-1 rounded-md border border-[var(--line)] bg-[var(--surface-subtle)] px-2 py-0.5 font-mono text-[11.5px] text-[var(--text)]">
              {pb.schedule_cron} ({pb.schedule_timezone || "UTC"})
            </span>
          </AdminMetaItem>
        )}
        {spaceName && (
          <AdminMetaItem label="Space">
            <span>{spaceName}</span>
          </AdminMetaItem>
        )}
        {sched?.next_run_at && (
          <AdminMetaItem label="Next run">
            <span>{dateTime(sched.next_run_at, pb.schedule_timezone)}</span>
          </AdminMetaItem>
        )}
        {pb.last_run_at && (
          <AdminMetaItem label="Last run">
            <span>{dateTime(pb.last_run_at)}</span>
          </AdminMetaItem>
        )}
      </AdminMetaGrid>
      {runs && (
        <div className="flex flex-col gap-[7px] border-t border-[var(--line)] pt-2.5">
          {runs.length === 0 ? (
            <div className="lbl">No recorded runs yet.</div>
          ) : (
            runs.slice(0, 8).map((r) => (
              <AdminSubRow key={r.run_id}>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    variant={
                      r.status === "done" || r.status === "completed"
                        ? "success"
                        : r.status === "failed"
                          ? "destructive"
                          : "accent"
                    }
                  >
                    {r.status}
                  </Badge>
                  <span className="lbl">{r.trigger_kind}</span>
                  <span className="lbl">{dateTime(r.started_at)}</span>
                  {r.material_change && <Badge variant="warning">Material change</Badge>}
                </div>
                {r.previous_run_id && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      onOpenDiff({
                        kind: "playbook_runs",
                        playbookId: pb.playbook_id,
                        leftRunId: r.previous_run_id!,
                        rightRunId: r.run_id,
                      })
                    }
                  >
                    <GitCompare size={12} /> Compare diff
                  </Button>
                )}
              </AdminSubRow>
            ))
          )}
        </div>
      )}
    </AdminCard>
  );
}

export function PlaybookList({
  spaces,
  onOpenDiff,
  visibleLimit,
  setVisibleLimit,
  scheduleByPlaybook,
  filtered,
  shown,
  openEdit,
  busyId,
  runOp,
  expandedRuns,
  loadingRunsId,
  toggleRuns,
}: PlaybookListProps) {
  return (
    <div className="flex flex-col gap-2.5">
      {shown.map((pb) => {
        const paused = isPlaybookPaused(pb);
        const sched = scheduleByPlaybook.get(pb.playbook_id);
        const runs = expandedRuns[pb.playbook_id];
        const isBusy = busyId === pb.playbook_id;
        const spaceName = spaces.find((s) => s.space_id === pb.space_id)?.name ?? pb.space_id;
        return (
          <PlaybookCard
            key={pb.playbook_id}
            onOpenDiff={onOpenDiff}
            openEdit={openEdit}
            runOp={runOp}
            loadingRunsId={loadingRunsId}
            toggleRuns={toggleRuns}
            pb={pb}
            paused={paused}
            sched={sched}
            runs={runs}
            isBusy={isBusy}
            spaceName={spaceName}
          />
        );
      })}
      <AdminShowMore
        remaining={filtered.length - visibleLimit}
        onMore={() => setVisibleLimit((n) => n + PAGE_SIZE)}
      />
    </div>
  );
}
