import { api } from "@/lib/api";
import { confirmDialog } from "@/lib/interface/confirm";
import { Copy, Trash2, Webhook, Zap } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { useWorkflowData } from "./hooks/useWorkflowData";

type EventSourcesPanelProps = {
  canManageAdmin: boolean;
  workflowData: ReturnType<typeof useWorkflowData>;
  copyIngestUrl: (sourceId: string) => void;
};
export function EventSourcesPanel({ canManageAdmin, workflowData, copyIngestUrl }: EventSourcesPanelProps) {
  const { sources, busEvents, loadAll } = workflowData;

  return (
    <div className="flex flex-col gap-6">
      <section className="page-sec">
        <div className="page-sec-head">
          <h2 className="page-sec-title flex items-center gap-2">
            <Webhook size={14} className="text-muted-foreground" /> Webhook &amp; Event Sources
          </h2>
        </div>
        {sources.length === 0 ? (
          <div className="lbl">
            No external webhook sources configured yet. Any system (Outlook, DealCloud, DocuSign, Datasite
            VDR, RSS/News, Custom HTTP) can post signed JSON to Conclave.
          </div>
        ) : (
          <div className="tactile-hairline-list">
            {sources.map((src) => (
              <div key={src.source_id} className="tactile-flow-row flex flex-col gap-1.5">
                <div className="tactile-flow-top">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="text-[14px] font-medium text-foreground">{src.display_name}</strong>
                    <code className="font-mono text-[11.5px] text-muted-foreground">{src.source_id}</code>
                    <Badge variant={src.has_secret ? "success" : "warning"}>
                      {src.auth_mode} ·{" "}
                      {src.has_secret ? `secret ${src.secret_hint || "set"}` : "secret missing"}
                    </Badge>
                    {src.division_id && <Badge variant="default">Division: {src.division_id}</Badge>}
                    {(src.allowed_spaces?.length ?? 0) > 0 && (
                      <Badge variant="default">{src.allowed_spaces!.length} room(s)</Badge>
                    )}
                  </div>
                  <div className="tactile-flow-actions">
                    <Button size="sm" variant="outline" onClick={() => copyIngestUrl(src.source_id)}>
                      <Copy size={12} /> Copy Ingest URL
                    </Button>
                    {canManageAdmin && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          void confirmDialog({
                            title: `Delete event source "${src.display_name}"?`,
                            body: "Incoming webhooks to this source ID will immediately be rejected.",
                            confirm: "Delete source",
                            danger: true,
                          }).then((ok) => {
                            if (!ok) return;
                            return api
                              .deleteEventSource(src.source_id)
                              .then(() => {
                                toast.success(`Deleted ${src.source_id}`);
                                void loadAll();
                              })
                              .catch((e) => toast.error((e as Error).message));
                          })
                        }
                      >
                        <Trash2 size={12} />
                      </Button>
                    )}
                  </div>
                </div>
                <div className="lbl font-mono text-[11.5px]">
                  POST{" "}
                  <code>
                    {window.location.origin}/api/events/ingest/{src.source_id}
                  </code>{" "}
                  · Header: <code>{src.signature_header}</code>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="page-sec">
        <div className="page-sec-head">
          <h2 className="page-sec-title flex items-center gap-2">
            <Zap size={14} className="text-muted-foreground" /> Recent Bus Events
          </h2>
        </div>
        {busEvents.length === 0 ? (
          <div className="lbl">No recent events recorded yet.</div>
        ) : (
          <div className="tactile-hairline-list">
            {busEvents.slice(0, 20).map((ev) => (
              <div
                key={ev.bus_event_id}
                className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border px-1 py-2.5 text-[12.5px] transition-colors hover:bg-[var(--hover)]"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <code className="font-mono text-[12px]">{ev.event_type}</code>
                  <Badge variant={ev.trust_level === "internal_verified" ? "success" : "warning"}>
                    {ev.source_id}
                  </Badge>
                  {ev.subject_ref && <span className="lbl">{ev.subject_ref}</span>}
                </div>
                <span className="lbl font-mono text-[11px]">{new Date(ev.received_at).toLocaleString()}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
