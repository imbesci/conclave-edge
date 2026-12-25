import { Loader2, Plus, Search } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { defaultSpaceId as pickDefaultSpace } from "@/lib/defaultSpace";
import type { FeatureViewProps } from "@/lib/features";
import { scenariosApi, type ScenarioSummary, type ScenarioTemplate } from "@/lib/scenarios";
import { cn, dateTime, plainAuthor } from "@/lib/utils";
import { Button } from "../ui/primitives";
import { TemplatePickerModal } from "./TemplatePickerModal";

import "./scenarios.css";
import { Page } from "../ui/Page";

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
    <Page
      title="Calculators"
      testId="scenarios-directory"
      busy={loadingTemplates || loadingItems}
      actions={
        <Button variant="accent" onClick={() => setPickerOpen(true)}>
          <Plus size={14} /> New calculator
        </Button>
      }
    >

        {/* Starter templates */}
        <section className="page-sec" aria-label="Starter templates">
          <div className="page-sec-head">
            <h2 className="page-sec-title">Templates</h2>
            {memberSpaces.length > 0 && (
              <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0, maxWidth: "100%", flexWrap: "wrap" }}>
                <label htmlFor="sc-default-room" className="lbl shrink-0">
                  Create in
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
                    <strong className="sc-dir-title">{tpl.title}</strong>
                    <span className="lbl shrink-0">{tpl.category}</span>
                  </div>
                  <div className="lbl" style={{ lineHeight: 1.45 }}>
                    {tpl.summary}
                  </div>
                  <div className="sc-chat-metrics">
                    {tpl.headline.slice(0, 3).map((h, i) => (
                      <div key={i} className={cn("sc-chat-metric", h.tone && `tone-${h.tone}`)}>
                        <div className="lbl">{h.label}</div>
                        <div className="sc-chat-metric-val">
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
                      {startingTemplate === tpl.template_id ? "Opening…" : "Use template"}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Saved room calculators */}
        <section className="page-sec" aria-label="Room calculators">
          <div className="page-sec-head">
            <h2 className="page-sec-title">Saved</h2>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 8, flex: "0 1 440px", minWidth: 0 }}>
              <div className="page-search">
                <Search size={14} />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search calculators"
                  aria-label="Search calculators"
                />
              </div>
              <select
                aria-label="Filter by room"
                className="sc-select"
                style={{ flex: "0 1 200px", minWidth: 0, height: 32, fontSize: 12.5 }}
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
            <div className="page-empty">
              <h2>
                {items.length === 0 ? "No calculators saved yet" : "No calculators match your filter"}
              </h2>
              <p>
                {items.length === 0
                  ? "Start from one of the templates above or ask an agent in any room to build a custom model."
                  : "Try clearing the search box or switching rooms."}
              </p>
            </div>
          )}

          {!loadingItems && !error && filtered.length > 0 && (
            <div className="sc-card-grid">
              {filtered.map((sc) => (
                <article key={sc.scenario_id} className="sc-dir-card is-link">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <button
                        type="button"
                        className="link-cover sc-dir-title"
                        onClick={() => navigate({ view: "scenario", scenarioId: sc.scenario_id })}
                      >
                        {sc.title}
                      </button>
                      <div className="lbl" style={{ marginTop: 2, overflowWrap: "anywhere" }}>
                        {sc.space_name} · v{sc.version}
                        {sc.cases_count > 0 ? ` · ${sc.cases_count} saved ${sc.cases_count === 1 ? "case" : "cases"}` : ""}
                      </div>
                    </div>
                  </div>

                  {sc.description && (
                    <div className="lbl" style={{ lineHeight: 1.45, overflowWrap: "anywhere" }}>
                      {sc.description.length > 130 ? `${sc.description.slice(0, 130)}…` : sc.description}
                    </div>
                  )}

                  {sc.headline.length > 0 && (
                    <div className="sc-chat-metrics">
                      {sc.headline.slice(0, 3).map((h, i) => (
                        <div key={i} className={cn("sc-chat-metric", h.tone && `tone-${h.tone}`)}>
                          <div className="lbl">{h.label}</div>
                          <div className="sc-chat-metric-val">
                            {h.text}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="lbl" style={{ marginTop: "auto", fontSize: 11.5, overflowWrap: "anywhere" }}>
                    {sc.saved_by_name ? `Updated by ${plainAuthor(sc.saved_by_name)} · ` : ""}
                    {dateTime(sc.created_at)}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

      {pickerOpen && (
        <TemplatePickerModal
          spaces={spaces}
          onClose={() => setPickerOpen(false)}
          onCreated={(id) => navigate({ view: "scenario", scenarioId: id })}
        />
      )}
    </Page>
  );
}
