import { Loader2, Play, Radar } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import type { Message } from "@/lib/api";
import {
  getSpaceMonitorsCached,
  invalidateSpaceMonitors,
  monitorsApi,
  navigateSpa,
  stateLabel,
  subscribeSpaceMonitors,
  type MonitorSummary,
} from "@/lib/monitors";
import { useSpace } from "@/lib/space-context";
import { InMenu, MenuItem } from "../ui/Menu";
import { MonitorFormModal } from "./MonitorFormModal";

import "./monitors.css";

export function MessageMonitorAction({ message }: { message: Message }) {
  const { spaceId, me, closed } = useSpace();
  const [open, setOpen] = useState(false);
  const [linked, setLinked] = useState<MonitorSummary[]>([]);
  const [startingId, setStartingId] = useState<string | null>(null);

  useEffect(() => {
    if (!spaceId) return;
    let alive = true;
    const refresh = () => {
      void getSpaceMonitorsCached(spaceId).then((all) => {
        if (!alive) return;
        const matches = all.filter(
          (m) =>
            (message.task_id && m.source_task_id === message.task_id) ||
            m.source_message_id === message.message_id,
        );
        setLinked(matches);
      });
    };
    refresh();
    const unsub = subscribeSpaceMonitors(refresh);
    return () => {
      alive = false;
      unsub();
    };
  }, [spaceId, message.task_id, message.message_id]);

  if (!spaceId) return null;

  const handleConfirm = async (m: MonitorSummary) => {
    setStartingId(m.monitor_id);
    try {
      await monitorsApi.act(m.monitor_id, "confirm");
      invalidateSpaceMonitors(spaceId);
      toast.success(`Started monitor "${m.name}"`);
    } catch (err) {
      toast.error((err as Error).message || "Could not start monitor.");
    } finally {
      setStartingId(null);
    }
  };

  return (
    <span className="mon-slot-wrap">
      {!closed && <InMenu>
        <MenuItem
          icon={<Radar size={14} />}
          title="Watch figures or conditions from this answer"
          onClick={() => setOpen(true)}
        >
          Monitor this
        </MenuItem>
      </InMenu>}

      {linked.map((m) => (
        <span key={m.monitor_id} className="mon-slot-card">
          <button
            type="button"
            className="mon-slot-link"
            onClick={() => navigateSpa(`/monitors/${encodeURIComponent(m.monitor_id)}`)}
          >
            <Radar size={11} />
            {m.name}
          </button>
          <span>({stateLabel(m.state)})</span>
          {!closed && m.state === "confirm" && m.created_by === me && (
            <button
              type="button"
              className="mon-slot-start"
              disabled={startingId === m.monitor_id}
              onClick={() => void handleConfirm(m)}
            >
              {startingId === m.monitor_id ? (
                <Loader2 size={10} className="animate-spin" />
              ) : (
                <Play size={10} style={{ display: "inline", marginRight: 2 }} />
              )}
              Start
            </button>
          )}
        </span>
      ))}

      {open && (
        <MonitorFormModal
          open={open}
          mode="create"
          me={me}
          fixedSpaceId={spaceId}
          sourceMessageId={message.message_id}
          autoDraft
          onClose={() => setOpen(false)}
          onSaved={(created) => {
            setOpen(false);
            toast.success(`Monitor "${created.name}" is now watching`);
            navigateSpa(`/monitors/${encodeURIComponent(created.monitor_id)}`);
          }}
        />
      )}
    </span>
  );
}
