import {
  Bookmark,
  BookmarkCheck,
  ExternalLink,
  Newspaper,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  ThumbsDown,
  Undo2,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { api, type DigestItem, type Person } from "@/lib/api";
import { useUserPreferences } from "@/lib/preferences";
import { Badge, Button } from "../ui/primitives";

type DigestViewProps = {
  me: Person;
  onAskAgent: (prompt: string) => void;
  onOpenWorkflows: () => void;
};

type DigestTab = "active" | "saved" | "dismissed" | "all";

function safeExternalUrl(raw: string): string | null {
  try {
    const u = new URL(raw);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

export function DigestView({ me, onAskAgent, onOpenWorkflows }: DigestViewProps) {
  const { preferences, updatePreferences } = useUserPreferences();
  const savedSensitivity =
    typeof preferences.extras?.digest_sensitivity === "number"
      ? Math.max(0, Math.min(100, Math.round(preferences.extras.digest_sensitivity)))
      : 50;

  const [tab, setTab] = useState<DigestTab>("active");
  const [sensitivity, setSensitivity] = useState<number>(savedSensitivity);
  const [items, setItems] = useState<DigestItem[]>([]);
  const [suppressed, setSuppressed] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const saveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setSensitivity(savedSensitivity);
  }, [savedSensitivity]);

  const load = useCallback(
    async (score: number, statusTab: DigestTab) => {
      setLoading(true);
      try {
        const res = await api.digest({
          min_score: statusTab === "active" ? score : undefined,
          status: statusTab,
          limit: 60,
        });
        setItems(res.items);
        setSuppressed(res.suppressed_count);
      } catch (err) {
        toast.error((err as Error).message || "Could not load Daily Digest");
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    void load(sensitivity, tab);
  }, [load, sensitivity, tab, me.principal_id]);

  useEffect(
    () => () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    },
    [],
  );

  const handleSensitivityChange = (next: number) => {
    const clamped = Math.max(0, Math.min(100, next));
    setSensitivity(clamped);
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      void updatePreferences({ extras: { digest_sensitivity: clamped } }).catch(() => undefined);
    }, 350);
  };

  const setItemStatus = async (item: DigestItem, status: "active" | "saved" | "dismissed" | "acted") => {
    if (busyId) return;
    setBusyId(item.item_id);
    try {
      await api.updateDigestItem(item.item_id, status);
      if (status === "dismissed") {
        toast.success("Dismissed — future digest runs will learn from this");
      } else if (status === "saved") {
        toast.success("Saved to your digest");
      }
      await load(sensitivity, tab);
    } catch (err) {
      toast.error((err as Error).message || "Could not update item");
    } finally {
      setBusyId(null);
    }
  };

  const runSuggestedAction = async (item: DigestItem) => {
    const prompt = (item.suggested_prompt || `Follow up on: ${item.title}\n\n${item.summary}`).trim();
    void api.updateDigestItem(item.item_id, "acted").catch(() => undefined);
    onAskAgent(prompt);
  };

  const scoreTone = (score: number): "success" | "warning" | "default" =>
    score >= 80 ? "success" : score >= 55 ? "warning" : "default";

  return (
    <div className="page-view" data-testid="digest-view">
      <div className="page-inner" style={{ maxWidth: 880, display: "flex", flexDirection: "column", gap: 16 }}>
        <header style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
          <div>
            <h1 style={{ fontSize: 20, fontWeight: 650, letterSpacing: "-0.02em", margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
              <Newspaper size={19} /> Daily Digest
            </h1>
            <p className="lbl" style={{ margin: "4px 0 0" }}>
              Curated intelligence from your autonomous agents, scored for relevance with 1-click next steps.
            </p>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <Button variant="outline" size="sm" onClick={onOpenWorkflows}>
              Configure Digest Agents
            </Button>
            <Button variant="outline" size="sm" disabled={loading} onClick={() => void load(sensitivity, tab)}>
              <RefreshCw size={12} className={loading ? "animate-spin" : undefined} /> Refresh
            </Button>
          </div>
        </header>

        {/* Sensitivity dial & filter tabs */}
        <section className="policy-card" style={{ gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {(["active", "saved", "dismissed", "all"] as DigestTab[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  className={`toggle-chip ${tab === t ? "is-selected" : ""}`}
                  onClick={() => setTab(t)}
                >
                  {t === "active" ? "Feed" : t === "saved" ? "Saved" : t === "dismissed" ? "Dismissed" : "All"}
                </button>
              ))}
            </div>
            {tab === "active" && (
              <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 260, flex: "1 1 280px", maxWidth: 420 }}>
                <SlidersHorizontal size={14} style={{ flexShrink: 0, opacity: 0.75 }} />
                <label style={{ display: "flex", flexDirection: "column", gap: 3, flex: 1 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
                    <span className="lbl">Relevance sensitivity</span>
                    <strong>{sensitivity}/100</strong>
                  </div>
                  <input
                    type="range"
                    aria-label="Relevance sensitivity"
                    min={0}
                    max={100}
                    step={5}
                    value={sensitivity}
                    onChange={(e) => handleSensitivityChange(Number(e.target.value))}
                  />
                </label>
              </div>
            )}
          </div>
          {tab === "active" && (
            <div className="lbl" style={{ fontSize: 12 }}>
              Showing <strong>{items.length}</strong> item{items.length === 1 ? "" : "s"}
              {suppressed > 0
                ? ` · ${suppressed} lower-relevance item${suppressed === 1 ? "" : "s"} suppressed below ${sensitivity}`
                : " · lower the slider to see more or raise it for strict signal only."}
            </div>
          )}
        </section>

        {/* Articles list */}
        {loading && items.length === 0 ? (
          <div className="policy-card">
            <span className="lbl">Loading digest…</span>
          </div>
        ) : items.length === 0 ? (
          <div className="policy-card" style={{ textAlign: "center", padding: "32px 20px" }}>
            <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 6 }}>
              {tab === "active"
                ? suppressed > 0
                  ? `All ${suppressed} recent items are below sensitivity ${sensitivity}`
                  : "No digest items yet"
                : `No ${tab} digest items`}
            </div>
            <p className="lbl" style={{ margin: "0 auto 14px", maxWidth: 440 }}>
              {suppressed > 0
                ? "Lower the relevance slider above to expand the feed."
                : "Set up a Daily Digest or Competitor Watch workflow agent to score and publish industry updates here."}
            </p>
            <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>
              {suppressed > 0 && (
                <Button variant="outline" size="sm" onClick={() => handleSensitivityChange(0)}>
                  Show all ({suppressed})
                </Button>
              )}
              <Button variant="accent" size="sm" onClick={onOpenWorkflows}>
                Set up a Digest Workflow
              </Button>
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {items.map((item) => {
              const safeHref = safeExternalUrl(item.source_url);
              return (
                <article
                  key={item.item_id}
                  className="policy-card"
                  style={{ gap: 10 }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, flexWrap: "wrap" }}>
                    <div style={{ flex: 1, minWidth: 220 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 4 }}>
                        <Badge variant={scoreTone(item.relevance_score)}>
                          Score {item.relevance_score}
                        </Badge>
                        {item.source_name && <Badge variant="default">{item.source_name}</Badge>}
                        <span className="lbl" style={{ fontSize: 11.5 }}>
                          {item.space_name} · {new Date(item.created_at).toLocaleDateString()}
                        </span>
                      </div>
                      <h2 style={{ fontSize: 15, fontWeight: 650, margin: 0, lineHeight: 1.35 }}>
                        {safeHref ? (
                          <a
                            href={safeHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{ color: "inherit", textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 5 }}
                          >
                            {item.title} <ExternalLink size={12} style={{ opacity: 0.65 }} />
                          </a>
                        ) : (
                          item.title
                        )}
                      </h2>
                    </div>
                  </div>

                  {item.summary && (
                    <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.5, color: "var(--text-secondary, var(--text))" }}>
                      {item.summary}
                    </p>
                  )}

                  {item.tags.length > 0 && (
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      {item.tags.map((t) => (
                        <span
                          key={t}
                          className="lbl"
                          style={{
                            fontSize: 11,
                            padding: "2px 7px",
                            borderRadius: 99,
                            border: "1px solid var(--line)",
                            background: "var(--surface-subtle)",
                          }}
                        >
                          #{t}
                        </span>
                      ))}
                    </div>
                  )}

                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", paddingTop: 4, borderTop: "1px solid var(--line)" }}>
                    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                      {(item.suggested_action || item.suggested_prompt) && (
                        <Button
                          size="sm"
                          variant="accent"
                          onClick={() => void runSuggestedAction(item)}
                        >
                          <Sparkles size={12} /> {item.suggested_action || "Follow up with agent"}
                        </Button>
                      )}
                    </div>
                    <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                      {item.status !== "dismissed" ? (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busyId === item.item_id}
                            onClick={() =>
                              void setItemStatus(item, item.status === "saved" ? "active" : "saved")
                            }
                          >
                            {item.status === "saved" ? (
                              <>
                                <BookmarkCheck size={12} /> Saved
                              </>
                            ) : (
                              <>
                                <Bookmark size={12} /> Save
                              </>
                            )}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busyId === item.item_id}
                            onClick={() => void setItemStatus(item, "dismissed")}
                          >
                            <ThumbsDown size={12} /> Not relevant
                          </Button>
                        </>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busyId === item.item_id}
                          onClick={() => void setItemStatus(item, "active")}
                        >
                          <Undo2 size={12} /> Restore
                        </Button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
