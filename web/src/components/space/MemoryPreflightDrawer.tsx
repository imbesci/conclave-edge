import { Brain, ExternalLink, Lock, Shield, Sparkles, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { memoriesApi, type EligibleMemoriesResponse } from "@/lib/memories";
import { Badge, Button } from "../ui/primitives";

type MemoryPreflightDrawerProps = {
  spaceId: string;
  threadRootId?: string;
  prompt?: string;
  onClose: () => void;
  onManageMemories: (memoryId?: string) => void;
};

/** Pre-flight task inspector ("What could this task source?"). Calls the exact same server-side
 * eligibility query in dry-run mode (writes zero read_log rows) and never leaks teammates' personal memories. */
export function MemoryPreflightDrawer({
  spaceId,
  threadRootId,
  prompt,
  onClose,
  onManageMemories,
}: MemoryPreflightDrawerProps) {
  const [data, setData] = useState<EligibleMemoriesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await memoriesApi.eligible(spaceId, {
        threadRootId,
        prompt: prompt?.trim() || undefined,
      });
      setData(res);
    } catch (err) {
      setError((err as Error).message || "Could not inspect eligible memories.");
    } finally {
      setLoading(false);
    }
  }, [spaceId, threadRootId, prompt]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div
      role="dialog"
      aria-label="What memories this task can source"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 80,
        background: "rgba(0,0,0,0.42)",
        display: "flex",
        justifyContent: "flex-end",
      }}
      onClick={onClose}
    >
      <div
        style={{
          width: "min(520px, 95vw)",
          height: "100%",
          background: "var(--surface)",
          borderLeft: "1px solid var(--line)",
          padding: 18,
          display: "flex",
          flexDirection: "column",
          gap: 14,
          overflowY: "auto",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Brain size={16} />
            <strong style={{ fontSize: 15 }}>What this task can source</strong>
          </div>
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <Button size="sm" variant="outline" onClick={() => onManageMemories()}>
              Manage all <ExternalLink size={12} />
            </Button>
            <button type="button" className="icon-tiny" onClick={onClose} aria-label="Close">
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="lbl">
          Dry-run preview using the exact same eligibility rules the agent runtime uses. Nothing is read or logged.
        </div>

        {loading && <div className="lbl">Checking eligible memories…</div>}
        {error && <div className="alert-box">{error}</div>}

        {data && (
          <>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Badge>{data.total_eligible} eligible</Badge>
              <Badge>{data.always_active.length} always active</Badge>
              <Badge>{data.available_to_recall.length} searchable</Badge>
              {(data.bridged || data.teams_bridged) && (
                <Badge variant="warning">Bridged room · personal memories suppressed</Badge>
              )}
              {!data.autonomous_memory_enabled && <Badge variant="warning">Autonomous memory off</Badge>}
            </div>

            <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <div className="lbl" style={{ fontWeight: 600, display: "flex", alignItems: "center", gap: 6 }}>
                <Shield size={13} /> Always active ({data.always_active.length})
              </div>
              {data.always_active.length === 0 ? (
                <div className="lbl">No standing corrections, directives, or pinned notes in this room.</div>
              ) : (
                data.always_active.map((m) => (
                  <div
                    key={m.memory_id}
                    style={{
                      border: "1px solid var(--line)",
                      borderRadius: 8,
                      padding: 10,
                      background: "var(--bg)",
                      display: "flex",
                      flexDirection: "column",
                      gap: 4,
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                      <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                        <strong style={{ fontSize: 13 }}>{m.title}</strong>
                        <Badge>{m.scope}</Badge>
                        <Badge variant={m.authority === "directive" ? "success" : "secondary"}>{m.authority}</Badge>
                      </div>
                      <button
                        type="button"
                        className="link-btn"
                        style={{ fontSize: 11.5 }}
                        onClick={() => onManageMemories(m.memory_id)}
                      >
                        Edit
                      </button>
                    </div>
                    <div style={{ fontSize: 12.5, color: "var(--muted-text)" }}>
                      {m.body.slice(0, 180)}
                      {m.body.length > 180 ? "…" : ""}
                    </div>
                  </div>
                ))
              )}
            </section>

            <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <div className="lbl" style={{ fontWeight: 600, display: "flex", alignItems: "center", gap: 6 }}>
                <Sparkles size={13} /> Available to recall ({data.available_to_recall.length})
              </div>
              {data.available_to_recall.length === 0 ? (
                <div className="lbl">No additional searchable memories in scope.</div>
              ) : (
                data.available_to_recall.map((m) => (
                  <div
                    key={m.memory_id}
                    style={{
                      border: "1px solid var(--line)",
                      borderRadius: 8,
                      padding: 10,
                      background: "var(--bg)",
                      display: "flex",
                      flexDirection: "column",
                      gap: 4,
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                      <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                        <strong style={{ fontSize: 13 }}>{m.title}</strong>
                        <Badge>{m.scope}</Badge>
                        {m.predicted_push && <Badge variant="success">Matches draft</Badge>}
                        {m.has_labels && (
                          <Badge variant="warning">
                            <Lock size={10} /> Pull only
                          </Badge>
                        )}
                      </div>
                      <button
                        type="button"
                        className="link-btn"
                        style={{ fontSize: 11.5 }}
                        onClick={() => onManageMemories(m.memory_id)}
                      >
                        Edit
                      </button>
                    </div>
                    <div style={{ fontSize: 12.5, color: "var(--muted-text)" }}>
                      {m.body.slice(0, 160)}
                      {m.body.length > 160 ? "…" : ""}
                    </div>
                  </div>
                ))
              )}
            </section>

            {data.exclusions.length > 0 && (
              <details>
                <summary className="lbl" style={{ cursor: "pointer", fontWeight: 600 }}>
                  Excluded memories of yours ({data.exclusions.length})
                </summary>
                <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 8 }}>
                  {data.exclusions.map((ex) => (
                    <div
                      key={ex.memory_id}
                      style={{
                        border: "1px dashed var(--line)",
                        borderRadius: 8,
                        padding: 8,
                        fontSize: 12,
                      }}
                    >
                      <strong>{ex.title}</strong> <span className="lbl">({ex.scope})</span>
                      <div className="lbl">{ex.reason}</div>
                    </div>
                  ))}
                </div>
              </details>
            )}
          </>
        )}
      </div>
    </div>
  );
}
