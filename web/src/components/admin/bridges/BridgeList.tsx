import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { type ChannelBinding, type ChannelDelivery, api } from "@/lib/api";
import { dateTime } from "@/lib/format/times";
import { ChevronDown, ChevronRight, KeyRound, Pause, Pencil, Play } from "lucide-react";
import { toast } from "sonner";
import { AdminSubRow } from "../shared/AdminRows";
import { AdminMetaGrid, AdminMetaItem } from "../shared/AdminMeta";
import { AdminCardHeader } from "../shared/AdminCardHeader";
import { AdminCard } from "../shared/AdminCard";
import { ConfirmDeleteAction } from "../shared/ConfirmDeleteAction";
import { useBridgeActions } from "./useBridgeActions";
import type { Dispatch, SetStateAction } from "react";

type BridgeListProps = {
  onChanged: () => void;
  filtered: ChannelBinding[];
  bridgeActions: ReturnType<typeof useBridgeActions>;
};
type BridgeCardProps = {
  onChanged: () => void;
  openEditor: (b?: ChannelBinding) => void;
  setOneTimeSecret: Dispatch<SetStateAction<{ bindingId: string; secret: string } | null>>;
  runAction: (id: string, fn: () => Promise<void>, fallbackErr: string) => Promise<void>;
  toggleDeliveries: (b: ChannelBinding) => Promise<void>;
  b: ChannelBinding;
  deliv: ChannelDelivery[];
  isBusy: boolean;
  mappedCount: number;
  confirmedCount: number;
};

function BridgeCard({
  onChanged,
  openEditor,
  setOneTimeSecret,
  runAction,
  toggleDeliveries,
  b,
  deliv,
  isBusy,
  mappedCount,
  confirmedCount,
}: BridgeCardProps) {
  return (
    <AdminCardHeader
      title={b.external_channel_name || b.external_channel_id}
      badges={
        <>
          <Badge variant={b.enabled ? "success" : "secondary"}>{b.enabled ? "Active" : "Paused"}</Badge>
          <Badge variant="secondary">{b.space_name || b.space_id}</Badge>
        </>
      }
      subtitle={
        <>
          {mappedCount === 1 ? "1 person" : `${mappedCount} people`}, {confirmedCount} confirmed ·{" "}
          <code>{b.external_channel_id}</code>
        </>
      }
      actions={
        <>
          <Button size="sm" variant="ghost" onClick={() => void toggleDeliveries(b)}>
            {deliv ? <ChevronDown size={12} /> : <ChevronRight size={12} />} Deliveries
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={isBusy}
            onClick={() =>
              void runAction(
                b.binding_id,
                async () => {
                  await api.patchChannelBinding(b.binding_id, { enabled: !b.enabled });
                  toast.success(b.enabled ? "Paused" : "Turned on");
                  onChanged();
                },
                "Could not change it",
              )
            }
          >
            {b.enabled ? <Pause size={12} /> : <Play size={12} />} {b.enabled ? "Pause" : "Enable"}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => openEditor(b)}>
            <Pencil size={12} /> Edit
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={isBusy}
            title="Make a new signing secret"
            onClick={() =>
              void runAction(
                b.binding_id,
                async () => {
                  const res = await api.rotateChannelSecret(b.binding_id);
                  setOneTimeSecret({ bindingId: b.binding_id, secret: res.signing_secret });
                  toast.success("Made a new signing secret");
                },
                "Could not rotate secret",
              )
            }
          >
            <KeyRound size={12} /> New secret
          </Button>
          <ConfirmDeleteAction
            busy={isBusy}
            ariaLabel="Disconnect"
            onConfirm={() =>
              runAction(
                b.binding_id,
                async () => {
                  await api.deleteChannelBinding(b.binding_id);
                  toast.success("Disconnected the channel");
                  onChanged();
                },
                "Could not disconnect it",
              )
            }
          />
        </>
      }
    />
  );
}

export function BridgeList({ onChanged, filtered, bridgeActions }: BridgeListProps) {
  const { openEditor, setOneTimeSecret, busyId, runAction, deliveries, toggleDeliveries } = bridgeActions;

  return (
    <div className="flex flex-col gap-2.5">
      {filtered.map((b) => {
        const deliv = deliveries[b.binding_id];
        const isBusy = busyId === b.binding_id;
        const mappedCount = b.mapped_user_count ?? Object.keys(b.allowed_external_users ?? {}).length;
        const confirmedCount = b.confirmed_users?.length ?? 0;
        return (
          <AdminCard key={b.binding_id} paused={!b.enabled}>
            <BridgeCard
              onChanged={onChanged}
              openEditor={openEditor}
              setOneTimeSecret={setOneTimeSecret}
              runAction={runAction}
              toggleDeliveries={toggleDeliveries}
              b={b}
              deliv={deliv}
              isBusy={isBusy}
              mappedCount={mappedCount}
              confirmedCount={confirmedCount}
            />
            <AdminMetaGrid>
              <AdminMetaItem label="Posts">
                <span>
                  {[b.post_agent_answers && "Answers", b.post_approvals && "Approvals"]
                    .filter(Boolean)
                    .join(" and ") || "Nothing"}
                </span>
              </AdminMetaItem>
              {b.webhook_url && (
                <AdminMetaItem label="Webhook">
                  <code className="lbl">{b.webhook_url}</code>
                </AdminMetaItem>
              )}
            </AdminMetaGrid>
            {deliv && (
              <div className="flex flex-col gap-[7px] border-t border-[var(--line)] pt-2.5">
                {deliv.length === 0 ? (
                  <div className="lbl">No outbound deliveries logged yet.</div>
                ) : (
                  deliv.slice(0, 8).map((d) => (
                    <AdminSubRow key={d.delivery_id}>
                      <div className="flex items-center gap-2">
                        <Badge variant={d.error ? "destructive" : "success"}>{d.status}</Badge>
                        <Badge variant="outline">{d.kind}</Badge>
                        <span className="lbl">{dateTime(d.created_at)}</span>
                      </div>
                      {d.error && <span className="lbl text-[var(--alert-ink)]">{d.error}</span>}
                    </AdminSubRow>
                  ))
                )}
              </div>
            )}
          </AdminCard>
        );
      })}
    </div>
  );
}
