import { Calculator, Loader2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import type { Space } from "@/lib/api";
import { defaultSpaceId as pickDefaultSpace } from "@/lib/defaultSpace";
import { navigateToScenario, scenariosApi, type ScenarioTemplate } from "@/lib/scenarios";
import { cn } from "@/lib/utils";
import { Badge, Button, Input } from "../ui/primitives";

import "./scenarios.css";

export function TemplatePickerModal({
  spaceId,
  spaces,
  onClose,
  onCreated,
}: {
  /** If set, creates directly in this room; otherwise lets the user pick a room. */
  spaceId?: string;
  spaces?: Space[];
  onClose: () => void;
  onCreated?: (scenarioId: string) => void;
}) {
  const memberSpaces = (spaces ?? []).filter((s) => s.member && !s.archived_at);
  const [targetSpaceId, setTargetSpaceId] = useState(
    spaceId || pickDefaultSpace(memberSpaces),
  );
  const [templates, setTemplates] = useState<ScenarioTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string>("rate-shock");
  const [customTitle, setCustomTitle] = useState("");
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    void scenariosApi
      .templates()
      .then((list) => {
        if (!alive) return;
        setTemplates(list);
        if (list[0]) setSelectedId(list[0].template_id);
      })
      .catch((err) => {
        if (alive) setError((err as Error).message || "Could not load templates.");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const activeSpace = spaceId || targetSpaceId;

  const handleStart = async () => {
    if (!activeSpace || !selectedId || creating) return;
    setCreating(true);
    try {
      const created = await scenariosApi.create(activeSpace, {
        template_id: selectedId,
        title: customTitle.trim() || undefined,
        post_message: true,
      });
      toast.success(`Started "${created.title}"`);
      onClose();
      if (onCreated) onCreated(created.scenario_id);
      else navigateToScenario(created.scenario_id);
    } catch (err) {
      toast.error((err as Error).message || "Could not start calculator.");
    } finally {
      setCreating(false);
    }
  };

  return (
    <div
      className="overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Start a calculator from a template"
      onClick={onClose}
    >
      <div
        className="dialog"
        style={{ width: "min(680px, calc(100vw - 24px))", maxHeight: "88vh", overflowY: "auto" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Calculator size={16} style={{ color: "var(--brand-accent)" }} />
            <strong style={{ fontSize: 15 }}>Start a calculator</strong>
          </div>
          <Button size="icon" variant="ghost" aria-label="Close" onClick={onClose}>
            <X size={15} />
          </Button>
        </div>

        <p className="lbl" style={{ marginTop: 6, marginBottom: 12 }}>
          Choose a starter model. You can adjust every input, save named cases, and export to Excel with live formulas.
        </p>

        {loading && (
          <div className="lbl" style={{ display: "flex", alignItems: "center", gap: 8, padding: "18px 0" }}>
            <Loader2 size={14} className="animate-spin" /> Loading templates…
          </div>
        )}
        {error && <div className="alert-box">{error}</div>}

        {!loading && !error && (
          <>
            <div className="sc-card-grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))" }}>
              {templates.map((tpl) => {
                const on = tpl.template_id === selectedId;
                return (
                  <button
                    key={tpl.template_id}
                    type="button"
                    className="sc-dir-card"
                    style={{
                      textAlign: "left",
                      cursor: "pointer",
                      borderColor: on ? "var(--brand-accent)" : undefined,
                      background: on ? "var(--accent-bg)" : undefined,
                    }}
                    aria-pressed={on}
                    onClick={() => setSelectedId(tpl.template_id)}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                      <strong style={{ fontSize: 13.5 }}>{tpl.title}</strong>
                      <Badge variant={on ? "accent" : "outline"}>{tpl.category}</Badge>
                    </div>
                    <div className="lbl" style={{ lineHeight: 1.45 }}>
                      {tpl.summary}
                    </div>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: "auto" }}>
                      {tpl.headline.slice(0, 3).map((h, i) => (
                        <span
                          key={i}
                          className={cn("sc-assumption-tag", h.tone === "good" && "is-human")}
                        >
                          {h.label}: <strong>{h.text}</strong>
                        </span>
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="sc-modal-fields">
              {!spaceId && (
                <div className="sc-field">
                  <label htmlFor="tpl-space-select">Room</label>
                  <select
                    id="tpl-space-select"
                    className="sc-select"
                    value={targetSpaceId}
                    onChange={(e) => setTargetSpaceId(e.target.value)}
                  >
                    {memberSpaces.map((sp) => (
                      <option key={sp.space_id} value={sp.space_id}>
                        {sp.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="sc-field">
                <label htmlFor="tpl-title-input">Title (optional)</label>
                <Input
                  id="tpl-title-input"
                  value={customTitle}
                  onChange={(e) => setCustomTitle(e.target.value)}
                  placeholder="Leave blank to use the template name"
                  maxLength={160}
                />
              </div>
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
              <Button variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button
                variant="accent"
                disabled={!activeSpace || !selectedId || creating}
                onClick={() => void handleStart()}
              >
                {creating ? "Creating…" : "Open calculator"}
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
