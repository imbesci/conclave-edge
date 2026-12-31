import { Loader2, Plus, Radar } from "lucide-react";
import { type Dispatch, type SetStateAction, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import type { Person, Space } from "@/lib/api";
import { defaultSpaceId as pickDefaultSpace } from "@/lib/rooms/default-space";
import type { FeatureViewProps } from "@/lib/account/features";
import { invalidateSpaceMonitors } from "@/lib/monitors/room-monitors";
import { monitorsApi } from "@/lib/monitors/monitors-api";
import { type MonitorSummary } from "@/lib/monitors/monitor-types";
import { Page } from "../../ui/Page";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { MonitorFormModal } from "../form/MonitorFormModal";
import { MonitorDetailPage } from "./MonitorDetailPage";
import { useMonitorList } from "./hooks/useMonitorList";
import { MonitorFilters } from "./MonitorFilters";
import { MonitorRows } from "./MonitorRows";
import type { AppRoute } from "@/lib/navigation/route-types";

export function MonitorsView(
  props: FeatureViewProps & { monitorId?: string; onNotificationsChanged?: () => void },
) {
  return props.monitorId ? (
    <MonitorDetailPage {...props} monitorId={props.monitorId} />
  ) : (
    <MonitorListPage {...props} />
  );
}

type QuickMonitorFormProps = {
  memberSpaces: Space[];
  quickSpace: string;
  setQuickSpace: Dispatch<SetStateAction<string>>;
  openModal: (reqText?: string) => void;
  quickText: string;
  setQuickText: Dispatch<SetStateAction<string>>;
};

function QuickMonitorForm({
  memberSpaces,
  quickSpace,
  setQuickSpace,
  openModal,
  quickText,
  setQuickText,
}: QuickMonitorFormProps) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        openModal(quickText.trim());
      }}
    >
      <div className="flex items-center gap-2 flex-wrap">
        <Input
          id="mon-quick-prompt"
          aria-label="What to watch, in your own words"
          className="flex-[1_1_220px] min-w-0 max-w-full"
          value={quickText}
          onChange={(e) => setQuickText(e.target.value)}
          placeholder="Say what to watch, like “tell me if Northwind's headroom drops below 10%”"
        />
        <select
          aria-label="Space for new monitor"
          value={quickSpace}
          onChange={(e) => setQuickSpace(e.target.value)}
        >
          {memberSpaces.map((s) => (
            <option key={s.space_id} value={s.space_id}>
              {s.name}
            </option>
          ))}
        </select>
        <Button type="submit" variant="secondary" disabled={!quickText.trim()}>
          Draft it
        </Button>
      </div>
    </form>
  );
}

type NoMonitorsProps = {
  memberSpaces: Space[];
  monitors: MonitorSummary[];
  openModal: (reqText?: string) => void;
};

function NoMonitors({ memberSpaces, monitors, openModal }: NoMonitorsProps) {
  return (
    <div className="page-empty">
      <Radar size={22} />
      <h2>{monitors.length === 0 ? "No monitors yet" : "No monitors match these filters"}</h2>
      <p>
        {monitors.length === 0
          ? "Watch a covenant, leverage ratio, credit rating, or issuer watchlist across any of your spaces. You can also ask in a chat or click Monitor this on any answer."
          : "Try clearing the search or switching tabs."}
      </p>
      {monitors.length === 0 && memberSpaces.length > 0 && (
        <Button variant="accent" onClick={() => openModal()}>
          <Plus size={14} /> Set up your first monitor
        </Button>
      )}
    </div>
  );
}

type MonitorCreateModalProps = {
  me: Person;
  spaces: Space[];
  navigate: (route: AppRoute, replace?: boolean) => void;
  quickSpace: string;
  modalOpen: boolean;
  setModalOpen: Dispatch<SetStateAction<boolean>>;
  modalAutoDraft: boolean;
  modalRequest: string;
  setQuickText: Dispatch<SetStateAction<string>>;
};

function MonitorCreateModal({
  me,
  spaces,
  navigate,
  quickSpace,
  modalOpen,
  setModalOpen,
  modalAutoDraft,
  modalRequest,
  setQuickText,
}: MonitorCreateModalProps) {
  return (
    <MonitorFormModal
      open={modalOpen}
      mode="create"
      me={me.principal_id}
      spaces={spaces}
      initialSpaceId={quickSpace}
      initialRequest={modalRequest}
      autoDraft={modalAutoDraft}
      onClose={() => setModalOpen(false)}
      onSaved={(created) => {
        setModalOpen(false);
        setQuickText("");
        toast.success(`Monitor "${created.name}" created`);
        navigate({ view: "monitors", monitorId: created.monitor_id });
      }}
    />
  );
}

function MonitorListPage({
  me,
  spaces,
  navigate,
  onNotificationsChanged,
}: FeatureViewProps & { onNotificationsChanged?: () => void }) {
  const memberSpaces = useMemo(() => spaces.filter((s) => s.member && !s.archived_at), [spaces]);
  const [quickSpace, setQuickSpace] = useState(() => pickDefaultSpace(memberSpaces));
  useEffect(() => {
    if (!quickSpace && memberSpaces[0]) setQuickSpace(pickDefaultSpace(memberSpaces));
  }, [memberSpaces, quickSpace]);
  const [monitors, setMonitors] = useState<MonitorSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const monitorList = useMonitorList(monitors, setMonitors, setLoading);
  const { error, load, filtered } = monitorList;
  const [modalOpen, setModalOpen] = useState(false);
  const [modalAutoDraft, setModalAutoDraft] = useState(false);
  const [modalRequest, setModalRequest] = useState("");
  const openModal = (reqText = "") => {
    setModalRequest(reqText);
    setModalAutoDraft(Boolean(reqText));
    setModalOpen(true);
  };
  const [busyId, setBusyId] = useState<string | null>(null);
  const quickConfirm = async (m: MonitorSummary) => {
    setBusyId(m.monitor_id);
    try {
      await monitorsApi.act(m.monitor_id, "confirm");
      invalidateSpaceMonitors(m.space_id);
      toast.success(`Started "${m.name}"`);
      onNotificationsChanged?.();
      await load(true);
    } catch (err) {
      toast.error((err as Error).message || "Could not start monitor.");
    } finally {
      setBusyId(null);
    }
  };
  const [quickText, setQuickText] = useState("");
  return (
    <Page
      hub="monitors"
      actions={
        <Button variant="accent" onClick={() => openModal()} disabled={memberSpaces.length === 0}>
          <Plus size={14} /> New monitor
        </Button>
      }
    >
      {memberSpaces.length > 0 && (
        <QuickMonitorForm
          memberSpaces={memberSpaces}
          quickSpace={quickSpace}
          setQuickSpace={setQuickSpace}
          openModal={openModal}
          quickText={quickText}
          setQuickText={setQuickText}
        />
      )}

      <MonitorFilters memberSpaces={memberSpaces} monitorList={monitorList} />

      {loading ? (
        <div className="lbl flex items-center gap-2 py-6">
          <Loader2 size={15} className="animate-spin" /> Loading monitors…
        </div>
      ) : error ? (
        <div className="alert-box flex items-center justify-between gap-2.5" role="alert">
          <span>{error}</span>
          <Button size="sm" variant="outline" onClick={() => void load(false)}>
            Retry
          </Button>
        </div>
      ) : filtered.length === 0 ? (
        <NoMonitors memberSpaces={memberSpaces} monitors={monitors} openModal={openModal} />
      ) : (
        <MonitorRows
          me={me}
          navigate={navigate}
          filtered={filtered}
          busyId={busyId}
          quickConfirm={quickConfirm}
        />
      )}

      <MonitorCreateModal
        me={me}
        spaces={spaces}
        navigate={navigate}
        quickSpace={quickSpace}
        modalOpen={modalOpen}
        setModalOpen={setModalOpen}
        modalAutoDraft={modalAutoDraft}
        modalRequest={modalRequest}
        setQuickText={setQuickText}
      />
    </Page>
  );
}
