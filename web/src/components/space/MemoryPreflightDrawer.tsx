import { Brain, ChevronDown, ExternalLink, Lock, Shield, Sparkles, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import {
  isTitleDerivedFromBody,
  memoriesApi,
  memoryScopeMeta,
  type EligibleMemoriesResponse,
  type EligibleMemoryItem,
} from "@/lib/memories";
import { Badge, Button } from "../ui/primitives";

type MemoryPreflightDrawerProps = {
  open?: boolean;
  spaceId: string;
  threadRootId?: string;
  prompt?: string;
  draftText?: string;
  onClose: () => void;
  onManageMemories: (memoryId?: string) => void;
};

function MemoryCard({
  item,
  onEdit,
  showRecallBadges = false,
}: {
  item: EligibleMemoryItem;
  onEdit: (memoryId: string) => void;
  showRecallBadges?: boolean;
}) {
  const scope = memoryScopeMeta(item.scope);
  const derived = isTitleDerivedFromBody(item.title, item.body);
  const bodyClip = item.body.length > 220 ? `${item.body.slice(0, 220).trimEnd()}…` : item.body;

  return (
    <div
      style={{
        border: "1px solid var(--line)",
        borderRadius: 10,
        padding: "12px 14px",
        background: "var(--card)",
        boxShadow: "var(--shadow-card)",
        display: "flex",
        flexDirection: "column",
        gap: 8,
      }}
    >
      {derived ? (
        <div
          style={{
            fontSize: 13.5,
            fontWeight: 500,
            lineHeight: 1.48,
            color: "var(--text)",
            overflowWrap: "anywhere",
          }}
        >
          {bodyClip}
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <div
            style={{
              fontSize: 13.5,
              fontWeight: 600,
              lineHeight: 1.4,
              color: "var(--text)",
              overflowWrap: "anywhere",
            }}
          >
            {item.title}
          </div>
          <div
            style={{
              fontSize: 12.5,
              lineHeight: 1.5,
              color: "var(--muted-text)",
              overflowWrap: "anywhere",
            }}
          >
            {bodyClip}
          </div>
        </div>
      )}

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 8,
          paddingTop: 8,
          borderTop: "1px solid color-mix(in srgb, var(--line) 70%, transparent)",
        }}
      >
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          <Badge variant={scope.variant} title={scope.hint}>
            {scope.label}
          </Badge>
          <Badge variant={item.authority === "directive" ? "success" : "secondary"}>
            {item.authority === "directive" ? "Directive" : "Reference"}
          </Badge>
          {showRecallBadges && item.predicted_push && <Badge variant="success">Matches draft</Badge>}
          {showRecallBadges && item.has_labels && (
            <Badge variant="warning">
              <Lock size={10} /> Pull only
            </Badge>
          )}
        </div>
        <button
          type="button"
          className="link-btn"
          style={{ fontSize: 12, fontWeight: 500, flexShrink: 0 }}
          onClick={() => onEdit(item.memory_id)}
        >
          Edit
        </button>
      </div>
    </div>
  );
}

export function MemoryPreflightDrawer({
  open = true,
  spaceId,
  threadRootId,
  prompt,
  draftText,
  onClose,
  onManageMemories,
}: MemoryPreflightDrawerProps) {
  const [data, setData] = useState<EligibleMemoriesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exclusionsOpen, setExclusionsOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const effectivePrompt = (prompt ?? draftText ?? "").trim() || undefined;

  const load = useCallback(async () => {
    if (!open) return;
    setLoading(true);
    setError(null);
    try {
      const res = await memoriesApi.eligible(spaceId, {
        threadRootId,
        prompt: effectivePrompt,
      });
      setData(res);
    } catch (err) {
      setError((err as Error).message || "Could not inspect eligible memories.");
    } finally {
      setLoading(false);
    }
  }, [open, spaceId, threadRootId, effectivePrompt]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panelRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
        return;
      }
      if (e.key === "Tab" && panelRef.current) {
        const focusables = Array.from(
          panelRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusables.length === 0) {
          e.preventDefault();
          panelRef.current.focus();
          return;
        }
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        if (e.shiftKey) {
          if (document.activeElement === first || document.activeElement === panelRef.current) {
            e.preventDefault();
            last.focus();
          }
        } else if (document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      previouslyFocused?.focus();
    };
  }, [open, onClose]);

  if (!open) return null;

  const drawerContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="What memories this task can source"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 95,
        background: "rgba(9, 9, 11, 0.56)",
        backdropFilter: "blur(2px)",
        display: "flex",
        justifyContent: "flex-end",
      }}
      onClick={onClose}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        style={{
          width: "min(480px, 94vw)",
          height: "100%",
          background: "var(--panel)",
          color: "var(--text)",
          borderLeft: "1px solid var(--line)",
          boxShadow: "var(--shadow-float)",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          outline: "none",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            flex: "none",
            padding: "16px 18px 14px",
            background: "var(--card)",
            borderBottom: "1px solid var(--line)",
            display: "flex",
            flexDirection: "column",
            gap: 10,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
              <span
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: 8,
                  background: "var(--accent-bg)",
                  border: "1px solid var(--accent-line)",
                  color: "var(--accent-ink)",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}
              >
                <Brain size={15} />
              </span>
              <div style={{ minWidth: 0 }}>
                <h2
                  style={{
                    margin: 0,
                    fontSize: 15,
                    fontWeight: 600,
                    letterSpacing: "-0.01em",
                    color: "var(--text)",
                  }}
                >
                  What this task can source
                </h2>
              </div>
            </div>
            <div style={{ display: "flex", gap: 6, alignItems: "center", flexShrink: 0 }}>
              <Button size="sm" variant="outline" onClick={() => onManageMemories()}>
                Manage all <ExternalLink size={12} />
              </Button>
              <button
                type="button"
                className="head-icon-btn"
                onClick={onClose}
                aria-label="Close"
                style={{ width: 28, height: 28 }}
              >
                <X size={16} />
              </button>
            </div>
          </div>

          <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.45, color: "var(--muted-text)" }}>
            Dry-run preview using the exact same eligibility rules the agent runtime uses. Nothing is read or
            logged.
          </p>

          {data && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <Badge variant="outline">{data.total_eligible} eligible</Badge>
              <Badge variant={data.always_active.length > 0 ? "success" : "outline"}>
                {data.always_active.length} always active
              </Badge>
              <Badge variant="outline">{data.available_to_recall.length} searchable</Badge>
              {(data.bridged || data.teams_bridged) && (
                <Badge variant="warning">Bridged room · personal memories suppressed</Badge>
              )}
              {!data.autonomous_memory_enabled && <Badge variant="warning">Autonomous memory off</Badge>}
            </div>
          )}
        </div>

        <div
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: "auto",
            padding: "16px 18px 24px",
            display: "flex",
            flexDirection: "column",
            gap: 18,
          }}
        >
          {loading && (
            <div
              style={{
                padding: "18px 14px",
                borderRadius: 10,
                border: "1px solid var(--line)",
                background: "var(--card)",
                fontSize: 13,
                color: "var(--muted-text)",
              }}
            >
              Checking eligible memories…
            </div>
          )}
          {error && <div className="alert-box">{error}</div>}

          {data && (
            <>
              <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div
                  style={{
                    fontSize: 11.5,
                    fontWeight: 600,
                    letterSpacing: "0.02em",
                    textTransform: "uppercase",
                    color: "var(--muted-text)",
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                  }}
                >
                  <Shield size={13} /> Always active ({data.always_active.length})
                </div>
                {data.always_active.length === 0 ? (
                  <div
                    style={{
                      padding: "12px 14px",
                      borderRadius: 10,
                      border: "1px dashed var(--line)",
                      background: "var(--surface-subtle)",
                      fontSize: 12.5,
                      color: "var(--muted-text)",
                    }}
                  >
                    No standing corrections, directives, or pinned notes in this room.
                  </div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {data.always_active.map((m) => (
                      <MemoryCard key={m.memory_id} item={m} onEdit={onManageMemories} />
                    ))}
                  </div>
                )}
              </section>

              <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div
                  style={{
                    fontSize: 11.5,
                    fontWeight: 600,
                    letterSpacing: "0.02em",
                    textTransform: "uppercase",
                    color: "var(--muted-text)",
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                  }}
                >
                  <Sparkles size={13} /> Available to recall ({data.available_to_recall.length})
                </div>
                {data.available_to_recall.length === 0 ? (
                  <div
                    style={{
                      padding: "12px 14px",
                      borderRadius: 10,
                      border: "1px dashed var(--line)",
                      background: "var(--surface-subtle)",
                      fontSize: 12.5,
                      color: "var(--muted-text)",
                    }}
                  >
                    No additional searchable memories in scope.
                  </div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {data.available_to_recall.map((m) => (
                      <MemoryCard key={m.memory_id} item={m} onEdit={onManageMemories} showRecallBadges />
                    ))}
                  </div>
                )}
              </section>

              {data.exclusions.length > 0 && (
                <section
                  style={{
                    border: "1px solid var(--line)",
                    borderRadius: 10,
                    background: "var(--card)",
                    overflow: "hidden",
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setExclusionsOpen((v) => !v)}
                    aria-expanded={exclusionsOpen}
                    style={{
                      width: "100%",
                      padding: "11px 14px",
                      border: 0,
                      background: "transparent",
                      color: "var(--muted-text)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                      cursor: "pointer",
                      fontSize: 12.5,
                      fontWeight: 600,
                      textAlign: "left",
                    }}
                  >
                    <span>Excluded memories of yours ({data.exclusions.length})</span>
                    <ChevronDown
                      size={14}
                      style={{
                        transform: exclusionsOpen ? "rotate(180deg)" : "rotate(0deg)",
                        transition: "transform 140ms ease",
                      }}
                    />
                  </button>
                  {exclusionsOpen && (
                    <div
                      style={{ borderTop: "1px solid var(--line)", display: "flex", flexDirection: "column" }}
                    >
                      {data.exclusions.map((ex, idx) => {
                        const sc = memoryScopeMeta(ex.scope);
                        return (
                          <div
                            key={ex.memory_id}
                            style={{
                              padding: "10px 14px",
                              borderTop: idx > 0 ? "1px solid var(--line)" : undefined,
                              display: "flex",
                              flexDirection: "column",
                              gap: 4,
                              background: "var(--surface-subtle)",
                            }}
                          >
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                gap: 8,
                              }}
                            >
                              <span
                                style={{
                                  fontSize: 12.5,
                                  fontWeight: 550,
                                  color: "var(--text)",
                                  overflowWrap: "anywhere",
                                }}
                              >
                                {ex.title}
                              </span>
                              <Badge variant={sc.variant}>{sc.label}</Badge>
                            </div>
                            <div style={{ fontSize: 12, color: "var(--muted-text)" }}>{ex.reason}</div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(drawerContent, document.body) : drawerContent;
}
