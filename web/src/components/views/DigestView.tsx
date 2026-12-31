import {
  Bookmark,
  BookmarkCheck,
  ExternalLink,
  Newspaper,
  RefreshCw,
  Sparkles,
  ThumbsDown,
  Undo2,
} from "lucide-react";
import { type Dispatch, type SetStateAction, useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { api, type DigestItem, type Person } from "@/lib/api";
import { useUserPreferences } from "@/lib/preferences";
import { Badge, Button } from "../ui/primitives";
import { Page } from "../ui/Page";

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

function useDigestItems(me: Person): {
  sensitivity: number;
  items: DigestItem[];
  suppressed: number;
  loading: boolean;
  load: (score: number, statusTab: DigestTab) => Promise<void>;
  tab: DigestTab;
  setTab: Dispatch<SetStateAction<DigestTab>>;
  handleSensitivityChange: (next: number) => void;
  busyId: string | null;
  setItemStatus: (item: DigestItem, status: "active" | "saved" | "dismissed" | "acted") => Promise<void>;
} {
  const { preferences, updatePreferences } = useUserPreferences();
  const savedSensitivity =
    typeof preferences.extras?.digest_sensitivity === "number"
      ? Math.max(0, Math.min(100, Math.round(preferences.extras.digest_sensitivity)))
      : 50;
  const [sensitivity, setSensitivity] = useState<number>(savedSensitivity);
  useEffect(() => {
    setSensitivity(savedSensitivity);
  }, [savedSensitivity]);
  const [items, setItems] = useState<DigestItem[]>([]);
  const [suppressed, setSuppressed] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async (score: number, statusTab: DigestTab) => {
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
  }, []);
  const [tab, setTab] = useState<DigestTab>("active");
  useEffect(() => {
    void load(sensitivity, tab);
  }, [load, sensitivity, tab, me.principal_id]);
  const saveTimerRef = useRef<number | null>(null);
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
  const [busyId, setBusyId] = useState<string | null>(null);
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
  return {
    sensitivity,
    items,
    suppressed,
    loading,
    load,
    tab,
    setTab,
    handleSensitivityChange,
    busyId,
    setItemStatus,
  };
}

type DigestItemsProps = {
  items: DigestItem[];
  busyId: string | null;
  setItemStatus: (item: DigestItem, status: "active" | "saved" | "dismissed" | "acted") => Promise<void>;
  runSuggestedAction: (item: DigestItem) => Promise<void>;
  scoreTone: (score: number) => "success" | "warning" | "default";
};

function DigestItems({ items, busyId, setItemStatus, runSuggestedAction, scoreTone }: DigestItemsProps) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {items.map((item) => {
        const safeHref = safeExternalUrl(item.source_url);
        return (
          <article
            key={item.item_id}
            className="policy-card relative flex flex-col gap-2.5 rounded-[10px] border border-[var(--line)] bg-[var(--card)] px-[15px] py-[13px] shadow-[var(--shadow-card)] transition-colors hover:border-[var(--line-strong)]"
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                gap: 10,
                flexWrap: "wrap",
              }}
            >
              <div style={{ flex: 1, minWidth: 220 }}>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    flexWrap: "wrap",
                    marginBottom: 4,
                  }}
                >
                  <Badge variant={scoreTone(item.relevance_score)}>Score {item.relevance_score}</Badge>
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
                      style={{
                        color: "inherit",
                        textDecoration: "none",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 5,
                      }}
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
              <p
                style={{
                  margin: 0,
                  fontSize: 13.5,
                  lineHeight: 1.5,
                  color: "var(--text-secondary, var(--text))",
                }}
              >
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

            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                flexWrap: "wrap",
                paddingTop: 4,
                borderTop: "1px solid var(--line)",
              }}
            >
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                {(item.suggested_action || item.suggested_prompt) && (
                  <Button size="sm" variant="accent" onClick={() => void runSuggestedAction(item)}>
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
                      onClick={() => void setItemStatus(item, item.status === "saved" ? "active" : "saved")}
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
  );
}

export function DigestView({ me, onAskAgent, onOpenWorkflows }: DigestViewProps) {
  const {
    sensitivity,
    items,
    suppressed,
    loading,
    load,
    tab,
    setTab,
    handleSensitivityChange,
    busyId,
    setItemStatus,
  } = useDigestItems(me);
  const runSuggestedAction = async (item: DigestItem) => {
    const prompt = (item.suggested_prompt || `Follow up on: ${item.title}\n\n${item.summary}`).trim();
    void api.updateDigestItem(item.item_id, "acted").catch(() => undefined);
    onAskAgent(prompt);
  };
  const scoreTone = (score: number): "success" | "warning" | "default" =>
    score >= 80 ? "success" : score >= 55 ? "warning" : "default";
  return (
    <Page
      hub="digest"
      width="text"
      testId="digest-view"
      actions={
        <>
          <Button
            variant="ghost"
            size="icon"
            title="Refresh"
            aria-label="Refresh"
            disabled={loading}
            onClick={() => void load(sensitivity, tab)}
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : undefined} />
          </Button>
          <Button variant="outline" onClick={onOpenWorkflows}>
            Choose sources
          </Button>
        </>
      }
    >
      <div className="page-filters">
        <div className="seg" role="group" aria-label="Which items">
          {(["active", "saved", "dismissed", "all"] as DigestTab[]).map((t) => (
            <button
              key={t}
              type="button"
              className={tab === t ? "on" : undefined}
              aria-pressed={tab === t}
              onClick={() => setTab(t)}
            >
              {t === "active" ? "New" : t === "saved" ? "Saved" : t === "dismissed" ? "Dismissed" : "All"}
            </button>
          ))}
        </div>
        {tab === "active" && (
          <label className="at-end digest-dial" title="Items scored below this are left out">
            <span>At least {sensitivity}% relevant</span>
            <input
              type="range"
              aria-label="Relevance sensitivity"
              min={0}
              max={100}
              step={5}
              value={sensitivity}
              style={{ "--at": `${sensitivity}%` } as React.CSSProperties}
              onChange={(e) => handleSensitivityChange(Number(e.target.value))}
            />
          </label>
        )}
      </div>
      {tab === "active" && items.length > 0 && suppressed > 0 && (
        <button
          type="button"
          className="link-btn"
          style={{ alignSelf: "flex-start" }}
          onClick={() => handleSensitivityChange(0)}
        >
          {suppressed} less relevant left out. Show all
        </button>
      )}

      {loading && items.length === 0 ? (
        <div className="lbl">Loading digest…</div>
      ) : items.length === 0 ? (
        <div className="page-empty">
          <Newspaper size={22} />
          <h2>
            {tab === "active"
              ? suppressed > 0
                ? "Nothing this relevant right now"
                : "Nothing in your digest yet"
              : `No ${tab === "all" ? "" : `${tab} `}items`}
          </h2>
          <p>
            {suppressed > 0
              ? `${suppressed} less relevant ${suppressed === 1 ? "item is" : "items are"} left out.`
              : "A workflow can watch the news, competitors or your deals, and put what matters here."}
          </p>
          {suppressed > 0 ? (
            <Button variant="outline" onClick={() => handleSensitivityChange(0)}>
              Show all
            </Button>
          ) : (
            <Button variant="accent" onClick={onOpenWorkflows}>
              Set up a workflow
            </Button>
          )}
        </div>
      ) : (
        <DigestItems
          items={items}
          busyId={busyId}
          setItemStatus={setItemStatus}
          runSuggestedAction={runSuggestedAction}
          scoreTone={scoreTone}
        />
      )}
    </Page>
  );
}
