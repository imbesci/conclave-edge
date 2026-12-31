import { closeEvidencePanel } from "@/components/viewers/evidence/evidence-viewer-helpers";
import { ApiError } from "@/lib/http/request";
import { invalidateSpaceMonitors } from "@/lib/monitors/room-monitors";
import { monitorsApi } from "@/lib/monitors/monitors-api";
import { type MonitorDetail, type MonitorAction, type MonitorReading } from "@/lib/monitors/monitor-types";
import type { AppRoute } from "@/lib/navigation/route-types";
import { startVisibleInterval } from "@/lib/interface/visibility-poll";
import { type Dispatch, type SetStateAction, useCallback, useEffect, useState, useMemo } from "react";
import { toast } from "sonner";

type UseMonitorDetailOptions = {
  monitorId: string;
  navigate: (route: AppRoute, replace?: boolean) => void;
  onNotificationsChanged: (() => void) | undefined;
  detail: MonitorDetail | null;
  setDetail: Dispatch<SetStateAction<MonitorDetail | null>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
  setMissing: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string>>;
};
export function useMonitorDetail({
  monitorId,
  navigate,
  onNotificationsChanged,
  detail,
  setDetail,
  setLoading,
  setMissing,
  setError,
}: UseMonitorDetailOptions) {
  const load = useCallback(
    async (silent = false) => {
      if (!silent) {
        setLoading(true);
        setError("");
        setMissing(false);
      }
      try {
        setDetail(await monitorsApi.get(monitorId));
        setMissing(false);
        setError("");
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          setMissing(true);
          setDetail(null);
        } else {
          setError((err as Error).message || "Could not load this monitor.");
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [monitorId],
  );
  useEffect(() => {
    void load(false);
  }, [load]);
  useEffect(() => {
    if (!detail?.checking) return;
    return startVisibleInterval(() => void load(true), 3000);
  }, [detail?.checking, load]);
  const [editOpen, setEditOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  useEffect(() => {
    if (editOpen || confirmDelete) closeEvidencePanel();
  }, [editOpen, confirmDelete]);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const runAction = async (action: MonitorAction, successMsg: string) => {
    if (!detail) return;
    setBusyAction(action);
    try {
      await monitorsApi.act(detail.monitor_id, action);
      invalidateSpaceMonitors(detail.space_id);
      toast.success(successMsg);
      if (action === "confirm" || action === "resume" || action === "pause") onNotificationsChanged?.();
      await load(true);
    } catch (err) {
      toast.error((err as Error).message || "Action failed.");
    } finally {
      setBusyAction(null);
    }
  };
  const handleDelete = async () => {
    if (!detail) return;
    setBusyAction("delete");
    try {
      await monitorsApi.remove(detail.monitor_id);
      invalidateSpaceMonitors(detail.space_id);
      toast.success("Monitor deleted");
      onNotificationsChanged?.();
      navigate({ view: "monitors" });
    } catch (err) {
      toast.error((err as Error).message || "Could not delete monitor.");
      setBusyAction(null);
    }
  };
  const latestByCell = useMemo(
    () => new Map<string, MonitorReading>((detail?.latest ?? []).map((r) => [`${r.subject}|${r.figure}`, r])),
    [detail?.latest],
  );
  const historyByCell = useMemo(
    () => new Map((detail?.history ?? []).map((h) => [`${h.subject}|${h.figure}`, h])),
    [detail?.history],
  );
  return {
    load,
    editOpen,
    setEditOpen,
    confirmDelete,
    setConfirmDelete,
    busyAction,
    runAction,
    handleDelete,
    latestByCell,
    historyByCell,
  };
}
