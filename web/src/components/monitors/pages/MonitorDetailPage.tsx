import { Button } from "@/components/ui/Button";
import type { MonitorAction, MonitorDetail } from "@/lib/monitors/monitor-types";
import { Share2, Loader2 } from "lucide-react";
import { MonitorDialog } from "../shared/MonitorDialog";
import { SectionCard } from "../shared/SectionCard";
import { Banner } from "../shared/Banner";
import { Page } from "@/components/ui/Page";
import type { Person, Space } from "@/lib/api";
import type { FeatureViewProps } from "@/lib/account/features";
import { type Dispatch, type SetStateAction, useState, useMemo } from "react";
import { toast } from "sonner";
import { MonitorFormModal } from "../form/MonitorFormModal";
import { FigureCards } from "./FigureCards";
import { WatchlistOverview } from "./WatchlistOverview";
import { AlertsAndActivity } from "./AlertsAndActivity";
import { useMonitorDetail } from "./hooks/useMonitorDetail";
import { MissingFiguresBanner } from "./MissingFiguresBanner";
import { MonitorOptionsMenu } from "./MonitorOptionsMenu";
import { buildRuleMetadata } from "./monitors-helpers";
import { MonitorUnavailable, MonitorNotFound, LastCheckFailedBanner } from "./MonitorNotices";
import { MonitorStateBadge } from "./MonitorStateBadge";
import { StoppedMonitorBanner } from "./StoppedMonitorBanner";

type NewMonitorBannerProps = {
  busyAction: string | null;
  runAction: (action: MonitorAction, successMsg: string) => Promise<void>;
};
export function NewMonitorBanner({ busyAction, runAction }: NewMonitorBannerProps) {
  return (
    <Banner
      tone="info"
      action={
        <Button
          size="sm"
          variant="outline"
          disabled={busyAction !== null}
          onClick={() => void runAction("share", "Monitor shared with newer room members")}
        >
          <Share2 size={13} /> Share with newer members
        </Button>
      }
    >
      People who joined this private room later can&apos;t see this monitor yet. Sharing it lets them follow
      future checks while keeping older readings private.
    </Banner>
  );
}
type RuleAndScheduleProps = {
  detail: MonitorDetail;
  setEditOpen: Dispatch<SetStateAction<boolean>>;
  ruleMetadata: [string, string][];
};
function RuleAndSchedule({ detail, setEditOpen, ruleMetadata }: RuleAndScheduleProps) {
  return (
    <SectionCard
      title="Rule and schedule"
      right={
        detail.can_edit && (
          <Button size="sm" variant="ghost" onClick={() => setEditOpen(true)}>
            Change
          </Button>
        )
      }
    >
      <ul className="m-0 p-0 list-none flex flex-col gap-2">
        {detail.conditions.map((c) => (
          <li key={c.id} className="text-[13px] text-[var(--text)]">
            {c.text}
          </li>
        ))}
      </ul>
      <div className="mt-3.5 grid grid-cols-[repeat(auto-fit,minmax(min(170px,100%),1fr))] gap-x-6 gap-y-3.5">
        {ruleMetadata.map(([k, v]) => (
          <div key={k} className="min-w-0">
            <div className="text-xs text-[var(--muted-text)]">{k}</div>
            <div className="mt-px text-[13px] text-[var(--text)] break-words">{v}</div>
          </div>
        ))}
      </div>
    </SectionCard>
  );
}
type EditMonitorModalProps = {
  me: Person;
  spaces: Space[];
  onNotificationsChanged: (() => void) | undefined;
  detail: MonitorDetail;
  load: (silent?: boolean) => Promise<void>;
  editOpen: boolean;
  setEditOpen: Dispatch<SetStateAction<boolean>>;
};
function EditMonitorModal({
  me,
  spaces,
  onNotificationsChanged,
  detail,
  load,
  editOpen,
  setEditOpen,
}: EditMonitorModalProps) {
  return (
    <MonitorFormModal
      open={editOpen}
      mode="edit"
      me={me.principal_id}
      spaces={spaces}
      fixedSpaceId={detail.space_id}
      existing={detail}
      onClose={() => setEditOpen(false)}
      onSaved={() => {
        setEditOpen(false);
        toast.success("Monitor updated");
        void load(true);
        onNotificationsChanged?.();
      }}
    />
  );
}
type DeleteMonitorDialogProps = {
  detail: MonitorDetail;
  monitorDetail: ReturnType<typeof useMonitorDetail>;
};
function DeleteMonitorDialog({ detail, monitorDetail }: DeleteMonitorDialogProps) {
  const { confirmDelete, setConfirmDelete, busyAction, handleDelete } = monitorDetail;

  return (
    <MonitorDialog
      open={confirmDelete}
      onClose={() => setConfirmDelete(false)}
      title="Delete monitor?"
      ariaLabel="Delete monitor"
      zIndexClass="z-[100]"
      maxWidthClass="max-w-[440px]"
      showClose={false}
    >
      <div className="px-[18px] py-4">
        <p className="m-0 text-[13.5px] text-[var(--text)]">
          Delete <strong>{detail.name}</strong>? Its check schedule, readings, and alert history will be
          permanently removed.
        </p>
      </div>
      <div className="flex items-center justify-end gap-2.5 px-[18px] py-3 border-t border-[var(--line)] bg-[var(--panel)]">
        <Button variant="ghost" onClick={() => setConfirmDelete(false)} disabled={busyAction === "delete"}>
          Cancel
        </Button>
        <Button variant="destructive" disabled={busyAction === "delete"} onClick={() => void handleDelete()}>
          {busyAction === "delete" && <Loader2 size={13} className="animate-spin" />}
          Delete monitor
        </Button>
      </div>
    </MonitorDialog>
  );
}
type MonitorDetailBodyProps = {
  props: FeatureViewProps & { monitorId: string; onNotificationsChanged?: () => void };
  detail: MonitorDetail;
  monitorDetail: ReturnType<typeof useMonitorDetail>;
  conditionTextById: Map<string, string>;
  focusedCell: string | null;
  isWatchlist: boolean;
  isCreator: boolean;
  isFollowing: boolean;
  canTakeOver: boolean;
  canCheckNow: boolean;
  focusChart: (cellKey: string) => void;
  ruleMetadata: [string, string][];
};

function MonitorDetailBody({
  props,
  detail,
  monitorDetail,
  conditionTextById,
  focusedCell,
  isWatchlist,
  isCreator,
  isFollowing,
  canTakeOver,
  canCheckNow,
  focusChart,
  ruleMetadata,
}: MonitorDetailBodyProps) {
  const { me, spaces, navigate, onNotificationsChanged } = props;
  const { load, editOpen, setEditOpen, busyAction, runAction, latestByCell, historyByCell } = monitorDetail;
  return (
    <Page
      title={detail.name}
      back={{ label: "Monitors", onClick: () => navigate({ view: "monitors" }) }}
      meta={<MonitorStateBadge navigate={navigate} detail={detail} />}
      actions={
        <MonitorOptionsMenu
          detail={detail}
          load={load}
          monitorDetail={monitorDetail}
          isCreator={isCreator}
          isFollowing={isFollowing}
          canTakeOver={canTakeOver}
          canCheckNow={canCheckNow}
        />
      }
    >
      {detail.state === "confirm" && (
        <StoppedMonitorBanner
          detail={detail}
          busyAction={busyAction}
          runAction={runAction}
          isCreator={isCreator}
        />
      )}

      {detail.state === "attention" && detail.state_reason && (
        <LastCheckFailedBanner detail={detail} setEditOpen={setEditOpen} />
      )}

      {detail.state === "paused" && detail.state_reason && (
        <MissingFiguresBanner
          detail={detail}
          busyAction={busyAction}
          runAction={runAction}
          canTakeOver={canTakeOver}
        />
      )}

      {!detail.seen_by_everyone && detail.space_kind === "private" && detail.can_edit && (
        <NewMonitorBanner busyAction={busyAction} runAction={runAction} />
      )}

      {detail.at_daily_limit && detail.state !== "paused" && (
        <Banner tone="warn">
          This monitor reached its daily limit of {detail.daily_limit} checks. Raise the limit in Edit if you
          need another check today.
        </Banner>
      )}

      {isWatchlist && detail.figures.length > 0 && (
        <WatchlistOverview detail={detail} latestByCell={latestByCell} focusChart={focusChart} />
      )}

      {detail.figures.length > 0 && (
        <FigureCards
          detail={detail}
          latestByCell={latestByCell}
          historyByCell={historyByCell}
          conditionTextById={conditionTextById}
          focusedCell={focusedCell}
        />
      )}

      <RuleAndSchedule detail={detail} setEditOpen={setEditOpen} ruleMetadata={ruleMetadata} />

      <AlertsAndActivity detail={detail} />

      <EditMonitorModal
        me={me}
        spaces={spaces}
        onNotificationsChanged={onNotificationsChanged}
        detail={detail}
        load={load}
        editOpen={editOpen}
        setEditOpen={setEditOpen}
      />

      <DeleteMonitorDialog detail={detail} monitorDetail={monitorDetail} />
    </Page>
  );
}

export function MonitorDetailPage(
  props: FeatureViewProps & { monitorId: string; onNotificationsChanged?: () => void },
) {
  const { monitorId, me, navigate, onNotificationsChanged } = props;
  const [detail, setDetail] = useState<MonitorDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState("");
  const monitorDetail = useMonitorDetail({
    monitorId,
    navigate,
    onNotificationsChanged,
    detail,
    setDetail,
    setLoading,
    setMissing,
    setError,
  });
  const { load } = monitorDetail;
  const conditionTextById = useMemo(
    () => new Map((detail?.conditions ?? []).map((c) => [c.id, c.text])),
    [detail?.conditions],
  );
  const [focusedCell, setFocusedCell] = useState<string | null>(null);
  if (loading) {
    return (
      <div className="page-view">
        <div className="page-inner">
          <div className="lbl flex items-center gap-2 py-6">
            <Loader2 size={15} className="animate-spin" /> Loading monitor…
          </div>
        </div>
      </div>
    );
  }
  if (missing) {
    return <MonitorUnavailable navigate={navigate} />;
  }
  if (error || !detail) {
    return <MonitorNotFound navigate={navigate} error={error} load={load} />;
  }
  const isWatchlist = detail.subjects.length > 1;
  const isCreator = detail.created_by === me.principal_id;
  const isFollowing = detail.tell_people.some((p) => p.id === me.principal_id);
  const canTakeOver =
    detail.state === "paused" &&
    !detail.can_edit &&
    detail.state_reason.toLowerCase().includes("take it over");
  const canCheckNow =
    (detail.state === "watching" || detail.state === "attention") &&
    detail.figures.length > 0 &&
    !detail.checking &&
    !detail.at_daily_limit;
  const focusChart = (cellKey: string) => {
    setFocusedCell(cellKey);
    document.getElementById(`mon-cell-${cellKey}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };
  const ruleMetadata = buildRuleMetadata(detail);
  return (
    <MonitorDetailBody
      props={props}
      detail={detail}
      monitorDetail={monitorDetail}
      conditionTextById={conditionTextById}
      focusedCell={focusedCell}
      isWatchlist={isWatchlist}
      isCreator={isCreator}
      isFollowing={isFollowing}
      canTakeOver={canTakeOver}
      canCheckNow={canCheckNow}
      focusChart={focusChart}
      ruleMetadata={ruleMetadata}
    />
  );
}
