import { Loader2, Play, Radar } from "lucide-react";
import { type Dispatch, type SetStateAction, useEffect, useState } from "react";
import { toast } from "sonner";

import type { Message } from "@/lib/api";
import { navigateSpa } from "@/lib/navigation/navigate-spa";
import { stateLabel } from "@/lib/monitors/monitor-words";
import {
  getSpaceMonitorsCached,
  invalidateSpaceMonitors,
  subscribeSpaceMonitors,
} from "@/lib/monitors/room-monitors";
import { monitorsApi } from "@/lib/monitors/monitors-api";
import { type MonitorSummary } from "@/lib/monitors/monitor-types";
import { useSpace } from "@/lib/rooms/space-context";
import { InMenu, MenuItem } from "../ui/Menu";
import { closeEvidencePanel } from "../viewers/evidence/evidence-viewer-helpers";
import { MonitorFormModal } from "./form/MonitorFormModal";

type MonitorActionMenuProps = {
  message: Message;
  spaceId: string;
  me: string;
  closed: boolean | undefined;
  linked: MonitorSummary[];
  open: boolean;
  setOpen: Dispatch<SetStateAction<boolean>>;
  startingId: string | null;
  handleConfirm: (m: MonitorSummary) => Promise<void>;
};

function MonitorActionMenu({
  message,
  spaceId,
  me,
  closed,
  linked,
  open,
  setOpen,
  startingId,
  handleConfirm,
}: MonitorActionMenuProps) {
  return (
    <span className="inline-flex items-center gap-1.5 flex-wrap">
      {!closed && (
        <InMenu>
          <MenuItem
            icon={<Radar size={14} />}
            title="Watch figures or conditions from this answer"
            onClick={() => {
              if (!closeEvidencePanel()) return;
              setOpen(true);
            }}
          >
            Monitor this
          </MenuItem>
        </InMenu>
      )}

      {linked.map((m) => (
        <span
          key={m.monitor_id}
          className="inline-flex items-center gap-1.5 px-2 py-[3px] rounded-[7px] border border-[var(--accent-line)] bg-[var(--accent-bg)] text-[var(--accent-ink)] text-xs max-w-full"
        >
          <button
            type="button"
            className="border-0 bg-transparent p-0 text-inherit font-semibold cursor-pointer inline-flex items-center gap-1 underline underline-offset-2"
            onClick={() => navigateSpa(`/monitors/${encodeURIComponent(m.monitor_id)}`)}
          >
            <Radar size={11} />
            {m.name}
          </button>
          <span>({stateLabel(m.state)})</span>
          {!closed && m.state === "confirm" && m.created_by === me && (
            <button
              type="button"
              className="border-0 rounded-[5px] bg-[var(--brand-accent)] text-white text-[11.5px] font-semibold px-2 py-0.5 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              disabled={startingId === m.monitor_id}
              onClick={() => void handleConfirm(m)}
            >
              {startingId === m.monitor_id ? (
                <Loader2 size={10} className="animate-spin" />
              ) : (
                <Play size={10} className="inline mr-0.5" />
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

export function MessageMonitorAction({ message }: { message: Message }) {
  const { spaceId, me, closed } = useSpace();
  const [linked, setLinked] = useState<MonitorSummary[]>([]);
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
  const [open, setOpen] = useState(false);
  const [startingId, setStartingId] = useState<string | null>(null);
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
    <MonitorActionMenu
      message={message}
      spaceId={spaceId}
      me={me}
      closed={closed}
      linked={linked}
      open={open}
      setOpen={setOpen}
      startingId={startingId}
      handleConfirm={handleConfirm}
    />
  );
}
