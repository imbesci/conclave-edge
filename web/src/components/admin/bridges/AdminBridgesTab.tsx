import { Copy, Link2, Plus } from "lucide-react";
import { type Dispatch, type SetStateAction, useMemo, useState } from "react";
import { toast } from "sonner";

import { type ChannelBinding, type Space } from "@/lib/api";
import { AdminChannelsSection } from "../../notifications/settings/AdminChannelsSection";
import { Button } from "@/components/ui/Button";
import { AdminFilterBar } from "../shared/AdminPrimitives";
import { AdminEmptyState } from "../shared/AdminEmptyState";
import { AdminAlertBanner } from "../shared/AdminAlertBanner";
import { EMPTY_FORM } from "./bridges-constants";
import { BridgeEditorModal } from "./BridgeEditorModal";
import { useBridgeActions } from "./useBridgeActions";
import { BridgeList } from "./BridgeList";

type AdminBridgesTabProps = {
  bindings: ChannelBinding[];
  spaces: Space[];
  canViewPlatform?: boolean;
  onChanged: () => void;
};

type OneTimeSecretBannerProps = {
  oneTimeSecret: { bindingId: string; secret: string };
  setOneTimeSecret: Dispatch<SetStateAction<{ bindingId: string; secret: string } | null>>;
};

function OneTimeSecretBanner({ oneTimeSecret, setOneTimeSecret }: OneTimeSecretBannerProps) {
  return (
    <AdminAlertBanner
      tone="success"
      onDismiss={() => setOneTimeSecret(null)}
      action={
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            void navigator.clipboard.writeText(oneTimeSecret.secret);
            toast.success("Secret copied");
          }}
        >
          <Copy size={12} /> Copy
        </Button>
      }
    >
      <strong>Signing secret:</strong> <code className="select-all">{oneTimeSecret.secret}</code>
      <div className="lbl">Copy it now. It isn’t shown again.</div>
    </AdminAlertBanner>
  );
}

export function AdminBridgesTab({
  bindings,
  spaces,
  canViewPlatform = false,
  onChanged,
}: AdminBridgesTabProps) {
  const counts = useMemo(() => {
    let active = 0,
      paused = 0;
    for (const b of bindings) b.enabled ? active++ : paused++;
    return { active, paused, all: bindings.length };
  }, [bindings]);
  const [statusFilter, setStatusFilter] = useState<"active" | "paused" | "all">("active");
  const [search, setSearch] = useState("");
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bindings.filter(
      (b) =>
        !(statusFilter === "active" && !b.enabled) &&
        !(statusFilter === "paused" && b.enabled) &&
        (!q ||
          [b.external_channel_name || "", b.external_channel_id, b.space_name || b.space_id].some((s) =>
            s.toLowerCase().includes(q),
          )),
    );
  }, [bindings, statusFilter, search]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ChannelBinding | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const bridgeActions = useBridgeActions({
    spaces,
    onChanged,
    setModalOpen,
    editing,
    setEditing,
    form,
    setForm,
  });
  const { openEditor, oneTimeSecret, setOneTimeSecret } = bridgeActions;
  return (
    <div data-testid="conclave-admin-bridges-tab" className="flex flex-col gap-3">
      {canViewPlatform && <AdminChannelsSection />}

      {oneTimeSecret && (
        <OneTimeSecretBanner oneTimeSecret={oneTimeSecret} setOneTimeSecret={setOneTimeSecret} />
      )}

      <AdminFilterBar
        status={statusFilter}
        onStatusChange={setStatusFilter}
        statusTabs={[
          { id: "active", label: "Active", count: counts.active },
          { id: "paused", label: "Paused", count: counts.paused },
          { id: "all", label: "All", count: counts.all },
        ]}
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search channels or rooms…"
        searchAriaLabel="Search channel bridges"
        actions={
          <Button size="sm" variant="accent" onClick={() => openEditor()}>
            <Plus size={13} /> Connect a channel
          </Button>
        }
      />

      {filtered.length === 0 ? (
        <AdminEmptyState
          icon={<Link2 size={22} />}
          title="No channels connected"
          description="Connect a Microsoft Teams channel to a room, and answers and approvals can be posted there."
        />
      ) : (
        <BridgeList onChanged={onChanged} filtered={filtered} bridgeActions={bridgeActions} />
      )}

      <BridgeEditorModal
        spaces={spaces}
        modalOpen={modalOpen}
        setModalOpen={setModalOpen}
        editing={editing}
        form={form}
        setForm={setForm}
        bridgeActions={bridgeActions}
      />
    </div>
  );
}
