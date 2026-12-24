import { Calculator, ExternalLink, Loader2, Plus, Search } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { defaultSpaceId as pickDefaultSpace } from "@/lib/defaultSpace";
import type { FeatureViewProps } from "@/lib/features";
import { scenariosApi, type ScenarioSummary, type ScenarioTemplate } from "@/lib/scenarios";
import { cn, dateTime } from "@/lib/utils";
import { Badge, Button, Input } from "../ui/primitives";
import { TemplatePickerModal } from "./TemplatePickerModal";

import "./scenarios.css";

export function ScenariosView({ spaces, navigate }: FeatureViewProps) {
  const [items, setItems] = useState<ScenarioSummary[]>([]);
  const [templates, setTemplates] = useState<ScenarioTemplate[]>([]);
  const [loadingTemplates, setLoadingTemplates] = useState(true);
  const [loadingItems, setLoadingItems] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [spaceFilter, setSpaceFilter] = useState<string>("all");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [startingTemplate, setStartingTemplate] = useState<string | null>(null);

  const memberSpaces = useMemo(
    () => spaces.filter((s) => s.member && !s.archived_at),
    [spaces],
  );
  const [defaultSpaceId, setDefaultSpaceId] = useState<string>(
    () => pickDefaultSpace(memberSpaces),
  );

  useEffect(() => {
    if (!defaultSpaceId && memberSpaces[0]) {
      setDefaultSpaceId(pickDefaultSpace(memberSpaces));
    }
  }, [defaultSpaceId, memberSpaces]);

  const loadAll = useCallback(() => {
    setLoadingTemplates(true);
    setLoadingItems(true);
    setError(null);
    void scenariosApi
      .templates()
      .then((tpls) => setTemplates(tpls))
      .catch((err) => setError((err as Error).message || "Could not load templates."))
      .finally(() => setLoadingTemplates(false));
    void scenariosApi
      .listAll()
      .then((list) => setItems(list))
      .catch((err) => setError((err as Error).message || "Could not load calculators."))
      .finally(() => setLoadingItems(false));
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (spaceFilter !== "all" && item.space_id !== spaceFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.space_name.toLowerCase().includes(q)
      );
    });
  }, [items, query, spaceFilter]);

  const quickStartTemplate = async (templateId: string) => {
    const sid = spaceFilter !== "all" ? spaceFilter : defaultSpaceId || pickDefaultSpace(memberSpaces);
    if (!sid) {
      toast.error("Join or create a room first.");
      return;
    }
    setStartingTemplate(templateId);
    try {
      const created = await scenariosApi.create(sid, { template_id: templateId, post_message: true });
      toast.success(`Started "${created.title}"`);
      navigate({ view: "scenario", scenarioId: created.scenario_id });
    } catch (err) {
      toast.error((err as Error).message || "Could not start calculator.");
    } finally {
      setStartingTemplate(null);
    }
  };

  return (
    <div
      className="sc-page"
      data-testid="scenarios-directory"
      data-loading={loadingTemplates || loadingItems ? "true" : "false"}
    >
      <div className="sc-inner">
        <header className="sc-head">
          <div className="sc-title-wrap">
            <h1 className="sc-title">Calculators</h1>
            <p className="sc-desc">
              Interactive scenario models built by agents or started from templates. Adjust assumptions live, compare named cases, and save to Excel with live formulas.
            </p>
          </div>
          <div className="sc-actions">
            <Button variant="accent" onClick={() => setPickerOpen(true)}>
              <Plus size={14} />
              New calculator
            </Button>
          </div>
        </header>

        {/* Starter templates */}
        <section className="sc-panel" aria-label="Starter templates">
          <div className="sc-panel-head">
            <div>
              <h2 className="sc-panel-title">Start without an agent</h2>
              <div className="lbl" style={{ marginTop: 2 }}>
                Ready-to-use financial models with live sliders, sensitivity tables, and Excel export.
              </div>
            </div>
            {memberSpaces.length > 0 && (
              <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0, maxWidth: "100%", flexWrap: "wrap" }}>
                <label htmlFor="sc-default-room" className="lbl shrink-0">
                  Create in:
                </label>
                <select
                  id="sc-default-room"
                  className="sc-select"
                  style={{ width: "auto", maxWidth: "min(220px, 100%)", minWidth: 0, height: 30, fontSize: 12.5 }}
                  value={spaceFilter !== "all" ? spaceFilter : defaultSpaceId}
                  onChange={(e) => setDefaultSpaceId(e.target.value)}
                >
                  {memberSpaces.map((sp) => (
                    <option key={sp.space_id} value={sp.space_id}>
                      {sp.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {loadingTemplates ? (
            <div className="lbl" style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Loader2 size={14} className="animate-spin" /> Loading templates…
            </div>
          ) : (
            <div className="sc-tpl-grid">
              {templates.map((tpl) => (
                <div key={tpl.template_id} className="sc-dir-card">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                    <strong style={{ fontSize: 14, overflowWrap: "anywhere" }}>{tpl.title}</strong>
                    <Badge variant="outline">{tpl.category}</Badge>
                  </div>
                  <div className="lbl" style={{ lineHeight: 1.45 }}>
                    {tpl.summary}
                  </div>
                  <div className="sc-chat-metrics" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(105px, 1fr))" }}>
                    {tpl.headline.slice(0, 3).map((h, i) => (
                      <div key={i} className={cn("sc-chat-metric", h.tone && `tone-${h.tone}`)}>
                        <div className="lbl" style={{ fontSize: 10.5 }}>{h.label}</div>
                        <div style={{ fontSize: 14, fontWeight: 650, fontVariantNumeric: "tabular-nums" }}>
                          {h.text}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div style={{ marginTop: "auto", paddingTop: 4 }}>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={startingTemplate === tpl.template_id || memberSpaces.length === 0}
                      onClick={() => void quickStartTemplate(tpl.template_id)}
                    >
                      <Calculator size={13} />
                      {startingTemplate === tpl.template_id ? "Opening…" : "Use template"}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Saved room calculators */}
        <section aria-label="Room calculators">
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              flexWrap: "wrap",
              marginBottom: 12,
            }}
          >
            <h2 className="sc-panel-title" style={{ fontSize: 15 }}>
              Saved calculators ({filtered.length})
            </h2>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", minWidth: 0, maxWidth: "100%" }}>
              <div style={{ position: "relative", width: "min(230px, 100%)", maxWidth: "100%" }}>
                <Search
                  size={13}
                  style={{
                    position: "absolute",
                    left: 10,
                    top: "50%",
                    transform: "translateY(-50%)",
                    color: "var(--muted-text)",
                    pointerEvents: "none",
                  }}
                />
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search calculators…"
                  aria-label="Search calculators"
                  style={{ paddingLeft: 30, height: 32, fontSize: 13 }}
                />
              </div>
              <select
                aria-label="Filter by room"
                className="sc-select"
                style={{ width: "auto", maxWidth: "min(220px, 100%)", minWidth: 0, height: 32, fontSize: 12.5 }}
                value={spaceFilter}
                onChange={(e) => setSpaceFilter(e.target.value)}
              >
                <option value="all">All rooms</option>
                {memberSpaces.map((sp) => (
                  <option key={sp.space_id} value={sp.space_id}>
                    {sp.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {error && (
            <div className="alert-box" role="alert">
              {error}
            </div>
          )}

          {loadingItems && (
            <div className="lbl" style={{ display: "flex", alignItems: "center", gap: 8, padding: "12px 0" }}>
              <Loader2 size={14} className="animate-spin" /> Loading saved calculators…
            </div>
          )}

          {!loadingItems && !error && filtered.length === 0 && (
            <div className="sc-panel" style={{ textAlign: "center", padding: "28px 16px" }}>
              <div style={{ fontWeight: 600, fontSize: 14 }}>
                {items.length === 0 ? "No calculators saved yet" : "No calculators match your filter"}
              </div>
              <p className="lbl" style={{ marginTop: 4 }}>
                {items.length === 0
                  ? "Start from one of the templates above or ask an agent in any room to build a custom model."
                  : "Try clearing the search box or switching rooms."}
              </p>
            </div>
          )}

          {!loadingItems && !error && filtered.length > 0 && (
            <div className="sc-card-grid">
              {filtered.map((sc) => (
                <article key={sc.scenario_id} className="sc-dir-card">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <strong style={{ fontSize: 14.5, overflowWrap: "anywhere" }}>{sc.title}</strong>
                      <div className="lbl" style={{ marginTop: 2, overflowWrap: "anywhere" }}>
                        {sc.space_name} · v{sc.version}
                        {sc.cases_count > 0 ? ` · ${sc.cases_count} saved ${sc.cases_count === 1 ? "case" : "cases"}` : ""}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="accent"
                      className="shrink-0"
                      onClick={() => navigate({ view: "scenario", scenarioId: sc.scenario_id })}
                    >
                      <ExternalLink size={12} />
                      Open
                    </Button>
                  </div>

                  {sc.description && (
                    <div className="lbl" style={{ lineHeight: 1.45, overflowWrap: "anywhere" }}>
                      {sc.description.length > 130 ? `${sc.description.slice(0, 130)}…` : sc.description}
                    </div>
                  )}

                  {sc.headline.length > 0 && (
                    <div className="sc-chat-metrics" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(105px, 1fr))" }}>
                      {sc.headline.slice(0, 3).map((h, i) => (
                        <div key={i} className={cn("sc-chat-metric", h.tone && `tone-${h.tone}`)}>
                          <div className="lbl" style={{ fontSize: 10.5 }}>{h.label}</div>
                          <div style={{ fontSize: 14, fontWeight: 650, fontVariantNumeric: "tabular-nums" }}>
                            {h.text}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="lbl" style={{ marginTop: "auto", fontSize: 11.5, overflowWrap: "anywhere" }}>
                    {sc.saved_by_name ? `Updated by ${sc.saved_by_name} · ` : ""}
                    {dateTime(sc.created_at)}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>

      {pickerOpen && (
        <TemplatePickerModal
          spaces={spaces}
          onClose={() => setPickerOpen(false)}
          onCreated={(id) => navigate({ view: "scenario", scenarioId: id })}
        />
      )}
    </div>
  );
}
