import type { AuditEventRow } from "@/lib/api";
import { dateTime } from "@/lib/format/times";
import { Search } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import type { ExplorerSubTab } from "./compliance-types";

type EventsExplorerProps = {
  explorerBusy: boolean;
  auditEvents: AuditEventRow[];
  auditStreams: string[];
  evStream: string;
  setEvStream: Dispatch<SetStateAction<string>>;
  evOp: string;
  setEvOp: Dispatch<SetStateAction<string>>;
  evQuery: string;
  setEvQuery: Dispatch<SetStateAction<string>>;
  loadExplorer: (sub?: ExplorerSubTab) => Promise<void>;
};

export function EventsExplorer({
  explorerBusy,
  auditEvents,
  auditStreams,
  evStream,
  setEvStream,
  evOp,
  setEvOp,
  evQuery,
  setEvQuery,
  loadExplorer,
}: EventsExplorerProps) {
  return (
    <>
      <form
        style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}
        onSubmit={(e) => {
          e.preventDefault();
          void loadExplorer("events");
        }}
      >
        <select
          className="version-select"
          aria-label="Filter audit stream"
          value={evStream}
          onChange={(e) => setEvStream(e.target.value)}
        >
          <option value="">All streams</option>
          {auditStreams.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <select
          className="version-select"
          aria-label="Filter audit op"
          value={evOp}
          onChange={(e) => setEvOp(e.target.value)}
        >
          <option value="">All ops</option>
          <option value="INSERT">INSERT</option>
          <option value="UPDATE">UPDATE</option>
          <option value="DELETE">DELETE</option>
        </select>
        <input
          className="version-select"
          style={{ flex: "1 1 180px", minWidth: 0 }}
          value={evQuery}
          onChange={(e) => setEvQuery(e.target.value)}
          placeholder="Filter by record, task, or space…"
        />
        <Button size="sm" type="submit" variant="accent" disabled={explorerBusy}>
          <Search size={12} /> Search
        </Button>
      </form>

      <div className="lbl">
        Zero-god-mode invariant active: personal and private room message bodies are automatically redacted
        unless formally released.
      </div>

      <div className="inbox-stack">
        {auditEvents.length === 0 ? (
          <div className="empty-card">
            <strong>No matching audit events</strong>
          </div>
        ) : (
          auditEvents.map((ev) => (
            <details key={ev.seq} className="inbox-card">
              <summary style={{ cursor: "pointer", listStyle: "none" }}>
                <div className="inbox-card-head">
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <Badge variant="outline">#{ev.seq}</Badge>
                    <strong>{ev.stream}</strong>
                    <Badge variant="secondary">{ev.op}</Badge>
                    <code className="lbl">{ev.record_id}</code>
                    {ev.exported && <Badge variant="success">WORM exported</Badge>}
                    {Boolean(ev.record?._redacted || ev.record?.body?._redacted) && (
                      <Badge variant="warning">Body redacted</Badge>
                    )}
                  </div>
                  <span className="lbl">{dateTime(ev.recorded_at)}</span>
                </div>
              </summary>
              <pre className="mono" style={{ marginTop: 8, maxHeight: 220, overflow: "auto" }}>
                {JSON.stringify(ev.record, null, 2)}
              </pre>
            </details>
          ))
        )}
      </div>
    </>
  );
}
