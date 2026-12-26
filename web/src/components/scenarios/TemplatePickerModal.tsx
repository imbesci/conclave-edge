import { Bot, Calculator, Loader2, Plus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import type { Space } from "@/lib/api";
import { defaultSpaceId as pickDefaultSpace } from "@/lib/defaultSpace";
import { useFeature } from "@/lib/feature-flags";
import {
  calculatorLibraryApi,
  navigateToScenario,
  type LibraryCalculatorSummary,
} from "@/lib/scenarios";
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
  const canUserAuthor = useFeature("calculators.user_authoring");
  const memberSpaces = (spaces ?? []).filter((s) => s.member && !s.archived_at);
  const [targetSpaceId, setTargetSpaceId] = useState(
    spaceId || pickDefaultSpace(memberSpaces),
  );
  const [calculators, setCalculators] = useState<LibraryCalculatorSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string>("");
  const [customTitle, setCustomTitle] = useState("");
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    void calculatorLibraryApi
      .list()
      .then((res) => {
        if (!alive) return;
        setCalculators(res.calculators);
        if (res.calculators[0]) setSelectedId(res.calculators[0].calc_id);
      })
      .catch((err) => {
        if (alive) setError((err as Error).message || "Could not load calculator library.");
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
      const created = await calculatorLibraryApi.instantiate(selectedId, {
        space_id: activeSpace,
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
      aria-label="Start a calculator from library"
      onClick={onClose}
    >
      <div
        className="dialog"
        style={{ width: "min(700px, calc(100vw - 24px))", maxHeight: "88vh", overflowY: "auto" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Calculator size={16} style={{ color: "var(--brand-accent)" }} />
            <strong style={{ fontSize: 15 }}>Open calculator in room</strong>
          </div>
          <Button size="icon" variant="ghost" aria-label="Close" onClick={onClose}>
            <X size={15} />
          </Button>
        </div>

        <p className="lbl" style={{ marginTop: 6, marginBottom: 12 }}>
          Choose a personal, divisional, or firm-wide calculator. You can adjust every input, save named cases, and export to Excel with live formulas.
        </p>

        {loading && (
          <div className="lbl" style={{ display: "flex", alignItems: "center", gap: 8, padding: "18px 0" }}>
            <Loader2 size={14} className="animate-spin" /> Loading library…
          </div>
        )}
        {error && <div className="alert-box">{error}</div>}

        {!loading && !error && (
          <>
            <div className="sc-card-grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(260px, 100%), 1fr))" }}>
              {calculators.map((calc) => {
                const on = calc.calc_id === selectedId;
                return (
                  <button
                    key={calc.calc_id}
                    type="button"
                    className="sc-dir-card"
                    style={{
                      textAlign: "left",
                      cursor: "pointer",
                      borderColor: on ? "var(--brand-accent)" : undefined,
                      background: on ? "var(--accent-bg)" : undefined,
                    }}
                    aria-pressed={on}
                    onClick={() => setSelectedId(calc.calc_id)}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                      <strong style={{ fontSize: 13.5 }}>{calc.title}</strong>
                      <Badge variant={on ? "accent" : "outline"}>{calc.scope_label}</Badge>
                    </div>
                    <div className="lbl" style={{ lineHeight: 1.45 }}>
                      {calc.description || calc.when_to_use || calc.category}
                    </div>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: "auto", alignItems: "center" }}>
                      {calc.effectively_agent_discoverable && (
                        <Badge variant="accent">
                          <Bot size={10} /> Agent
                        </Badge>
                      )}
                      {calc.headline.slice(0, 2).map((h, i) => (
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
                  placeholder="Leave blank to use the library calculator name"
                  maxLength={160}
                />
              </div>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginTop: 16 }}>
              {canUserAuthor ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    onClose();
                    window.history.pushState(null, "", "/calculators/new");
                    window.dispatchEvent(new PopStateEvent("popstate"));
                  }}
                >
                  <Plus size={13} /> Build from scratch
                </Button>
              ) : (
                <span />
              )}
              <div style={{ display: "flex", gap: 8 }}>
                <Button variant="ghost" onClick={onClose}>
                  Cancel
                </Button>
                <Button
                  variant="accent"
                  disabled={!activeSpace || !selectedId || creating}
                  onClick={() => void handleStart()}
                >
                  {creating ? "Opening…" : "Open calculator"}
                </Button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
