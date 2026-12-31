import { api, type EventSource } from "@/lib/api";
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
type EventSourceListProps = {
  canManageAdmin: boolean;
  copyIngestUrl: (sourceId: string) => void;
  sources: EventSource[];
  loadAll: () => Promise<void>;
};

function EventSourceList({ canManageAdmin, copyIngestUrl, sources, loadAll }: EventSourceListProps) {
  return (
    <section className="policy-card relative flex flex-col gap-2.5 rounded-[10px] border border-[var(--line)] bg-[var(--card)] px-[15px] py-[13px] shadow-[var(--shadow-card)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="m-0 flex items-center gap-[7px] text-[15px] font-semibold tracking-[-0.01em]">
          <Webhook size={15} /> Webhook &amp; Event Sources
        </h2>
      </div>
      {sources.length === 0 ? (
        <div className="lbl">
          No external webhook sources configured yet. Any system (Outlook, DealCloud, DocuSign, Datasite VDR,
          RSS/News, Custom HTTP) can post signed JSON to Conclave.
        </div>
      ) : (
        sources.map((src) => (
          <div
            key={src.source_id}
            style={{
              border: "1px solid var(--line)",
              borderRadius: 10,
              padding: "10px 12px",
              background: "var(--surface-subtle)",
              display: "flex",
              flexDirection: "column",
              gap: 6,
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 8,
                flexWrap: "wrap",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <strong>{src.display_name}</strong>
                <code style={{ fontSize: 12 }}>{src.source_id}</code>
                <Badge variant={src.has_secret ? "success" : "warning"}>
                  {src.auth_mode} · {src.has_secret ? `secret ${src.secret_hint || "set"}` : "secret missing"}
                </Badge>
                {src.division_id && <Badge variant="default">Division: {src.division_id}</Badge>}
                {(src.allowed_spaces?.length ?? 0) > 0 && (
                  <Badge variant="default">{src.allowed_spaces!.length} room(s)</Badge>
                )}
              </div>
              <div style={{ display: "flex", gap: 6 }}>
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
            <div className="lbl" style={{ fontSize: 12 }}>
              POST{" "}
              <code>
                {window.location.origin}/api/events/ingest/{src.source_id}
              </code>{" "}
              · Header: <code>{src.signature_header}</code>
            </div>
          </div>
        ))
      )}
    </section>
  );
}

export function EventSourcesPanel({ canManageAdmin, workflowData, copyIngestUrl }: EventSourcesPanelProps) {
  const { sources, busEvents, loadAll } = workflowData;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <EventSourceList
        canManageAdmin={canManageAdmin}
        copyIngestUrl={copyIngestUrl}
        sources={sources}
        loadAll={loadAll}
      />

      <section className="policy-card relative flex flex-col gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--card)] px-[15px] py-[13px] shadow-[var(--shadow-card)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="m-0 flex items-center gap-[7px] text-[15px] font-semibold tracking-[-0.01em]">
            <Zap size={15} /> Recent Bus Events
          </h2>
        </div>
        {busEvents.length === 0 ? (
          <div className="lbl">No recent events recorded yet.</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {busEvents.slice(0, 20).map((ev) => (
              <div
                key={ev.bus_event_id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 10,
                  padding: "6px 10px",
                  borderRadius: 8,
                  border: "1px solid var(--line)",
                  fontSize: 12.5,
                  flexWrap: "wrap",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <code>{ev.event_type}</code>
                  <Badge variant={ev.trust_level === "internal_verified" ? "success" : "warning"}>
                    {ev.source_id}
                  </Badge>
                  {ev.subject_ref && <span className="lbl">{ev.subject_ref}</span>}
                </div>
                <span className="lbl" style={{ fontSize: 11.5 }}>
                  {new Date(ev.received_at).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
