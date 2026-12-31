import { Menu, MenuItem } from "@/components/ui/Menu";
import { Button } from "@/components/ui/Button";
import type { MonitorDetail } from "@/lib/monitors/monitor-types";
import { Bell, BellOff, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { useMonitorDetail } from "./hooks/useMonitorDetail";

type MonitorOptionsMenuProps = {
  detail: MonitorDetail;
  load: (silent?: boolean) => Promise<void>;
  monitorDetail: ReturnType<typeof useMonitorDetail>;
  isCreator: boolean;
  isFollowing: boolean;
  canTakeOver: boolean;
  canCheckNow: boolean;
};
export function MonitorOptionsMenu({
  detail,
  load,
  monitorDetail,
  isCreator,
  isFollowing,
  canTakeOver,
  canCheckNow,
}: MonitorOptionsMenuProps) {
  const { setEditOpen, setConfirmDelete, busyAction, runAction } = monitorDetail;

  return (
    <>
      {detail.state === "confirm" && isCreator && (
        <Button
          variant="accent"
          disabled={busyAction !== null}
          onClick={() => void runAction("confirm", "Monitor started")}
        >
          Start monitor
        </Button>
      )}
      {detail.can_edit &&
        detail.figures.length > 0 &&
        detail.state !== "confirm" &&
        detail.state !== "paused" && (
          <Button
            variant="outline"
            disabled={!canCheckNow || busyAction !== null}
            title={
              detail.at_daily_limit
                ? `Daily limit of ${detail.daily_limit} checks reached`
                : detail.checking
                  ? "A check is already running"
                  : "Run a check right now"
            }
            onClick={() => void runAction("check", "Check started")}
          >
            {busyAction === "check" && <Loader2 size={13} className="animate-spin" />}
            Check now
          </Button>
        )}
      {detail.can_edit && (detail.state === "watching" || detail.state === "attention") && (
        <Button
          variant="outline"
          disabled={busyAction !== null}
          onClick={() => void runAction("pause", "Monitor paused")}
        >
          Pause
        </Button>
      )}
      {(detail.can_edit || canTakeOver) && detail.state === "paused" && (
        <Button
          variant="accent"
          disabled={busyAction !== null}
          onClick={() => void runAction("resume", "Monitor resumed")}
        >
          {canTakeOver ? "Take over & resume" : "Resume"}
        </Button>
      )}
      {detail.can_edit && (
        <Button variant="outline" onClick={() => setEditOpen(true)}>
          Edit
        </Button>
      )}
      <Menu label="More for this monitor" align="end" triggerClassName="head-icon-btn">
        {detail.tell === "people" && (
          <MenuItem
            icon={isFollowing ? <BellOff size={14} /> : <Bell size={14} />}
            disabled={busyAction !== null}
            onClick={() =>
              void runAction(
                isFollowing ? "unfollow" : "follow",
                isFollowing ? "You will no longer be notified" : "You will now be notified",
              )
            }
          >
            {isFollowing ? "Mute alerts" : "Notify me"}
          </MenuItem>
        )}
        <MenuItem icon={<RefreshCw size={14} />} onClick={() => void load(true)}>
          Refresh
        </MenuItem>
        {detail.can_edit && (
          <MenuItem
            icon={<Trash2 size={14} />}
            aria-label="Delete monitor"
            onClick={() => setConfirmDelete(true)}
          >
            Delete
          </MenuItem>
        )}
      </Menu>
    </>
  );
}
