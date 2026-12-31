import type { Space, WorkflowAgent, WorkflowRun } from "@/lib/api";
import { dateTime } from "@/lib/format/times";
import { Activity, Database } from "lucide-react";
import { Modal } from "../ui/Modal";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { useWorkflowData } from "./hooks/useWorkflowData";

type WorkflowRunsModalProps = {
  spaces: Space[];
  onOpenSpace: (spaceId: string) => void;
  workflowData: ReturnType<typeof useWorkflowData>;
};
type RecentRunsListProps = {
  spaces: Space[];
  onOpenSpace: (spaceId: string) => void;
  inspectWf: WorkflowAgent | null;
  inspectRuns: WorkflowRun[];
};

function RecentRunsList({ spaces, onOpenSpace, inspectWf, inspectRuns }: RecentRunsListProps) {
  return (
    <div>
      <h3
        style={{
          fontSize: 13.5,
          fontWeight: 650,
          margin: "0 0 8px",
          display: "flex",
          alignItems: "center",
          gap: 6,
        }}
      >
        <Activity size={14} /> Recent Runs ({inspectRuns.length})
      </h3>
      {inspectRuns.length === 0 ? (
        <div className="lbl">No runs recorded yet.</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {inspectRuns.map((r) => (
            <div
              key={r.run_id}
              style={{
                padding: "8px 10px",
                borderRadius: 8,
                border: "1px solid var(--line)",
                fontSize: 12,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                <span>
                  <Badge
                    variant={r.status === "done" ? "success" : r.status === "failed" ? "warning" : "default"}
                  >
                    {r.status}
                  </Badge>{" "}
                  <span className="lbl">{r.trigger_kind}</span>
                </span>
                <span className="lbl">{dateTime(r.started_at)}</span>
              </div>
              {r.summary && <div style={{ marginTop: 4 }}>{r.summary}</div>}
              {r.space_id !== inspectWf?.space_id && spaces.some((s) => s.space_id === r.space_id) && (
                <button type="button" className="link-btn" onClick={() => onOpenSpace(r.space_id)}>
                  Open the session
                </button>
              )}
              {r.error && (
                <div className="lbl" style={{ marginTop: 4, color: "var(--danger)" }}>
                  {r.error}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function WorkflowRunsModal({ spaces, onOpenSpace, workflowData }: WorkflowRunsModalProps) {
  const { inspectWf, setInspectWf, inspectRuns, inspectState } = workflowData;

  return (
    <Modal
      open={Boolean(inspectWf)}
      onOpenChange={(v) => !v && setInspectWf(null)}
      size="xl"
      title={inspectWf ? `${inspectWf.name} · Runs & Persistent Memory` : ""}
      bodyClassName="gap-3.5"
      footer={
        <Button variant="outline" onClick={() => setInspectWf(null)}>
          Close
        </Button>
      }
    >
      <div>
        <h3
          style={{
            fontSize: 13.5,
            fontWeight: 650,
            margin: "0 0 8px",
            display: "flex",
            alignItems: "center",
            gap: 6,
          }}
        >
          <Database size={14} /> Persistent Workflow Memory ({inspectState.length})
        </h3>
        {inspectState.length === 0 ? (
          <div className="lbl">No persistent state keys saved yet.</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {inspectState.map((st) => (
              <div
                key={st.state_key}
                style={{
                  padding: "8px 10px",
                  borderRadius: 8,
                  border: "1px solid var(--line)",
                  background: "var(--surface-subtle)",
                  fontSize: 12,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                  <strong>{st.state_key}</strong>
                  <span className="lbl">{new Date(st.updated_at).toLocaleString()}</span>
                </div>
                <pre style={{ margin: 0, whiteSpace: "pre-wrap", wordBreak: "break-word", fontSize: 11.5 }}>
                  {JSON.stringify(st.value, null, 2)}
                </pre>
              </div>
            ))}
          </div>
        )}
      </div>

      <RecentRunsList
        spaces={spaces}
        onOpenSpace={onOpenSpace}
        inspectWf={inspectWf}
        inspectRuns={inspectRuns}
      />
    </Modal>
  );
}
