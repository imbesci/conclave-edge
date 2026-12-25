import {
  Bot,
  Copy,
  Edit3,
  ExternalLink,
  Loader2,
  Lock,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { confirmDialog } from "@/lib/confirm";
import { defaultSpaceId as pickDefaultSpace } from "@/lib/defaultSpace";
import { useFeature } from "@/lib/feature-flags";
import type { FeatureViewProps } from "@/lib/features";
import {
  calculatorLibraryApi,
  scenariosApi,
  type CalculatorPromotion,
  type LibraryCalculatorSummary,
  type LibraryListResponse,
  type ScenarioSummary,
} from "@/lib/scenarios";
import { cn, dateTime, plainAuthor } from "@/lib/utils";
import { Badge, Button } from "../ui/primitives";
import { Page } from "../ui/Page";
import { CalculatorPromotionReviewModal } from "./CalculatorPromotionReviewModal";
import { PromoteCalculatorModal } from "./PromoteCalculatorModal";
import { TemplatePickerModal } from "./TemplatePickerModal";

import "./scenarios.css";

type DirTab = "personal" | "shared" | "rooms" | "promotions";

export function ScenariosView({ me, spaces, navigate }: FeatureViewProps) {
  const canAgentUse = useFeature("calculators.agents");
  const canUserAuthor = useFeature("calculators.user_authoring");

  const [tab, setTab] = useState<DirTab>("personal");
  const [library, setLibrary] = useState<LibraryListResponse | null>(null);
  const [items, setItems] = useState<ScenarioSummary[]>([]);
  const [promotions, setPromotions] = useState<CalculatorPromotion[]>([]);
  const [loadingLib, setLoadingLib] = useState(true);
  const [loadingItems, setLoadingItems] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [spaceFilter, setSpaceFilter] = useState<string>("all");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [promoteTarget, setPromoteTarget] = useState<{
    calc: LibraryCalculatorSummary;
    kind: "publish" | "update" | "enable_discovery";
  } | null>(null);
  const [reviewPromoId, setReviewPromoId] = useState<string | null>(null);

  const memberSpaces = useMemo(
    () => spaces.filter((s) => s.member && !s.archived_at),
    [spaces],
  );
  const [defaultSpaceId, setDefaultSpaceId] = useState<string>(() =>
    pickDefaultSpace(memberSpaces),
  );

  useEffect(() => {
    if (!defaultSpaceId && memberSpaces[0]) {
      setDefaultSpaceId(pickDefaultSpace(memberSpaces));
    }
  }, [defaultSpaceId, memberSpaces]);

  const loadAll = useCallback(() => {
    setLoadingLib(true);
    setLoadingItems(true);
    setError(null);
    void calculatorLibraryApi
      .list()
      .then((res) => setLibrary(res))
      .catch((err) => setError((err as Error).message || "Could not load calculator library."))
      .finally(() => setLoadingLib(false));
    void scenariosApi
      .listAll()
      .then((list) => setItems(list))
      .catch((err) => setError((err as Error).message || "Could not load room calculators."))
      .finally(() => setLoadingItems(false));
    void calculatorLibraryApi
      .listPromotions()
      .then((list) => setPromotions(list))
      .catch(() => setPromotions([]));
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const personalCalcs = useMemo(
    () => (library?.calculators ?? []).filter((c) => c.scope === "personal"),
    [library],
  );
  const sharedCalcs = useMemo(
    () => (library?.calculators ?? []).filter((c) => c.scope !== "personal"),
    [library],
  );

  // If user authoring is disabled and the user has no personal calculators, switch to shared library.
  // If they DO have personal calculators, keep My Calculators accessible (read-only) so they can manage/pause discovery.
  useEffect(() => {
    if (!canUserAuthor && tab === "personal" && !loadingLib && personalCalcs.length === 0) {
      setTab("shared");
    }
  }, [canUserAuthor, tab, loadingLib, personalCalcs.length]);

  const matchesQuery = useCallback(
    (c: LibraryCalculatorSummary) => {
      const q = query.trim().toLowerCase();
      if (!q) return true;
      return (
        c.title.toLowerCase().includes(q) ||
        c.slug.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q) ||
        c.when_to_use.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q)
      );
    },
    [query],
  );

  const filteredPersonal = useMemo(() => personalCalcs.filter(matchesQuery), [personalCalcs, matchesQuery]);
  const filteredShared = useMemo(() => sharedCalcs.filter(matchesQuery), [sharedCalcs, matchesQuery]);

  const filteredRooms = useMemo(() => {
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

  const pendingPromotionsCount = useMemo(
    () => promotions.filter((p) => p.status === "pending").length,
    [promotions],
  );

  const instantiateCalc = async (calc: LibraryCalculatorSummary) => {
    const sid = spaceFilter !== "all" ? spaceFilter : defaultSpaceId || pickDefaultSpace(memberSpaces);
    if (!sid) {
      toast.error("Join or create a room first.");
      return;
    }
    setOpeningId(calc.calc_id);
    try {
      const created = await calculatorLibraryApi.instantiate(calc.calc_id, {
        space_id: sid,
        post_message: true,
      });
      toast.success(`Opened "${created.title}" in room`);
      navigate({ view: "scenario", scenarioId: created.scenario_id });
    } catch (err) {
      toast.error((err as Error).message || "Could not open calculator.");
    } finally {
      setOpeningId(null);
    }
  };

  const toggleDiscoverable = async (calc: LibraryCalculatorSummary) => {
    const next = !calc.agent_discoverable;
    if (calc.scope !== "personal" && next) {
      setPromoteTarget({ calc, kind: "enable_discovery" });
      return;
    }
    if (calc.scope !== "personal" && !next) {
      const ok = await confirmDialog({
        title: `Pause agent discovery for "${calc.title}"?`,
        body:
          "Agents will immediately stop discovering or running this shared calculator. Re-enabling discovery later requires approval.",
        confirm: "Pause discovery",
        danger: true,
      });
      if (!ok) return;
    }
    setTogglingId(calc.calc_id);
    try {
      await calculatorLibraryApi.patch(calc.calc_id, { agent_discoverable: next });
      toast.success(
        next
          ? `"${calc.title}" is now discoverable by agents in your personal chats`
          : `Paused agent discovery for "${calc.title}"`,
      );
      loadAll();
    } catch (err) {
      toast.error((err as Error).message || "Could not update discoverability.");
    } finally {
      setTogglingId(null);
    }
  };

  const forkToPersonal = async (calc: LibraryCalculatorSummary) => {
    try {
      const created = await calculatorLibraryApi.create({
        from_calc_id: calc.calc_id,
        title: `${calc.title} (Copy)`,
      });
      toast.success(`Saved personal copy "${created.title}"`);
      navigate({ view: "calculator-builder", calcId: created.calc_id });
    } catch (err) {
      toast.error((err as Error).message || "Could not fork calculator.");
    }
  };

  const archivePersonal = async (calc: LibraryCalculatorSummary) => {
    if (
      !(await confirmDialog({
        title: `Archive "${calc.title}"?`,
        body: "It will be removed from your library and agents will no longer discover it.",
        confirm: "Archive",
        danger: true,
      }))
    ) {
      return;
    }
    try {
      await calculatorLibraryApi.archive(calc.calc_id);
      toast.success(`Archived "${calc.title}"`);
      loadAll();
    } catch (err) {
      toast.error((err as Error).message || "Could not archive calculator.");
    }
  };

  const withdrawPromotion = async (promo: CalculatorPromotion) => {
    try {
      await calculatorLibraryApi.cancelPromotion(promo.request_id, "Withdrawn by author");
      toast.success(`Withdrew promotion request for "${promo.title}"`);
      loadAll();
    } catch (err) {
      toast.error((err as Error).message || "Could not cancel promotion request.");
    }
  };

  const effectiveAgentsOn = canAgentUse && (library?.agents_enabled ?? true);

  return (
    <Page
      title="Calculators"
      testId="scenarios-directory"
      busy={loadingLib || loadingItems}
      actions={
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Button variant="outline" onClick={() => setPickerOpen(true)}>
            <ExternalLink size={13} /> Open template in room
          </Button>
          {canUserAuthor && (
            <Button
              variant="accent"
              data-testid="new-custom-calculator-btn"
              onClick={() => navigate({ view: "calculator-builder" })}
            >
              <Plus size={14} /> New calculator
            </Button>
          )}
        </div>
      }
    >
      {!effectiveAgentsOn && (
        <div className="sc-banner" role="status" style={{ marginBottom: 14 }}>
          <span>
            <strong>Agent calculator use is disabled by platform policy.</strong> You can still build and configure calculators here; agents will discover opted-in calculators once an admin enables <code>calculators.agents</code>.
          </span>
        </div>
      )}

      {/* Navigation tabs + search + target room picker */}
      <div
        className="page-filters"
        style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap", marginBottom: 16 }}
      >
        <div className="seg" role="tablist" aria-label="Calculator library sections">
          {(canUserAuthor || personalCalcs.length > 0) && (
            <button
              type="button"
              role="tab"
              aria-selected={tab === "personal"}
              className={cn(tab === "personal" && "on")}
              onClick={() => setTab("personal")}
            >
              My calculators
              {personalCalcs.length > 0 && <span className="seg-count">{personalCalcs.length}</span>}
            </button>
          )}
          <button
            type="button"
            role="tab"
            aria-selected={tab === "shared"}
            className={cn(tab === "shared" && "on")}
            onClick={() => setTab("shared")}
          >
            Shared &amp; official
            {sharedCalcs.length > 0 && <span className="seg-count">{sharedCalcs.length}</span>}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "rooms"}
            className={cn(tab === "rooms" && "on")}
            onClick={() => setTab("rooms")}
          >
            Room calculators
            {items.length > 0 && <span className="seg-count">{items.length}</span>}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "promotions"}
            className={cn(tab === "promotions" && "on")}
            onClick={() => setTab("promotions")}
          >
            Approvals
            {pendingPromotionsCount > 0 && <span className="seg-count">{pendingPromotionsCount}</span>}
          </button>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <div className="page-search">
            <Search size={14} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search calculators"
              aria-label="Search calculators"
            />
          </div>
          {memberSpaces.length > 0 && (
            <select
              aria-label="Default room for opening calculators"
              className="sc-select"
              style={{ width: "auto", maxWidth: 210, height: 32, fontSize: 12.5 }}
              value={tab === "rooms" ? spaceFilter : defaultSpaceId}
              onChange={(e) =>
                tab === "rooms" ? setSpaceFilter(e.target.value) : setDefaultSpaceId(e.target.value)
              }
            >
              {tab === "rooms" && <option value="all">All rooms</option>}
              {memberSpaces.map((sp) => (
                <option key={sp.space_id} value={sp.space_id}>
                  {sp.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {error && (
        <div className="alert-box" role="alert" style={{ marginBottom: 14 }}>
          {error}
        </div>
      )}

      {/* TAB 1: My Calculators (Personal, Layer 1 & Layer 2) */}
      {tab === "personal" && (
        <section className="page-sec" aria-label="My personal calculators">
          {loadingLib ? (
            <div className="lbl" style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Loader2 size={14} className="animate-spin" /> Loading your calculators…
            </div>
          ) : filteredPersonal.length === 0 ? (
            <div className="page-empty">
              <h2>{personalCalcs.length === 0 ? "No personal calculators yet" : "No matching calculators"}</h2>
              <p>
                {personalCalcs.length === 0
                  ? "Build a custom calculator private to you, opt it into agent discovery to test it in your personal chats, then submit it for divisional or firm-wide approval."
                  : "Try clearing the search box."}
              </p>
              {canUserAuthor && personalCalcs.length === 0 && (
                <Button variant="accent" onClick={() => navigate({ view: "calculator-builder" })}>
                  <Plus size={14} /> Build calculator from scratch
                </Button>
              )}
            </div>
          ) : (
            <div className="sc-card-grid">
              {filteredPersonal.map((calc) => (
                <article key={calc.calc_id} className="sc-dir-card" data-testid={`personal-calc-card-${calc.slug}`}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                    <div style={{ minWidth: 0 }}>
                      <strong className="sc-dir-title">{calc.title}</strong>
                      <div className="lbl" style={{ marginTop: 2, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
                          <Lock size={11} /> Only you
                        </span>
                        <span>· <code>{calc.slug}</code> · v{calc.active_version}</span>
                      </div>
                    </div>
                    <Badge variant="outline">{calc.category}</Badge>
                  </div>

                  {calc.description && (
                    <div className="lbl" style={{ lineHeight: 1.45 }}>
                      {calc.description.length > 130 ? `${calc.description.slice(0, 130)}…` : calc.description}
                    </div>
                  )}

                  {calc.headline.length > 0 && (
                    <div className="sc-chat-metrics">
                      {calc.headline.slice(0, 3).map((h, i) => (
                        <div key={i} className={cn("sc-chat-metric", h.tone && `tone-${h.tone}`)}>
                          <div className="lbl">{h.label}</div>
                          <div className="sc-chat-metric-val">{h.text}</div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Layer 2: Agent discoverable toggle */}
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                      padding: "7px 10px",
                      borderRadius: 7,
                      border: "1px solid var(--line)",
                      background: calc.agent_discoverable ? "var(--accent-bg)" : "transparent",
                    }}
                  >
                    <div style={{ display: "flex", flexDirection: "column", gap: 1, minWidth: 0 }}>
                      <span style={{ fontSize: 12, fontWeight: 550, display: "inline-flex", alignItems: "center", gap: 5 }}>
                        <Bot size={13} /> Agent discoverable
                      </span>
                      <span className="lbl" style={{ fontSize: 11 }}>
                        {!calc.agent_discoverable
                          ? "Private — agents cannot discover this"
                          : effectiveAgentsOn
                            ? "Active in your personal chats"
                            : "Saved (paused while admin flag is off)"}
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={calc.agent_discoverable}
                      aria-label={`Toggle agent discoverable for ${calc.title}`}
                      data-testid={`toggle-discoverable-${calc.slug}`}
                      className="sc-switch"
                      disabled={togglingId === calc.calc_id}
                      onClick={() => void toggleDiscoverable(calc)}
                    >
                      {calc.agent_discoverable ? "On" : "Off"}
                    </button>
                  </div>

                  {calc.pending_promotion && (
                    <div className="lbl" style={{ fontSize: 11.5, color: "var(--brand-accent)" }}>
                      Pending approval → {calc.pending_promotion.target_scope} ({calc.pending_promotion.target_slug})
                    </div>
                  )}

                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: "auto", paddingTop: 4 }}>
                    {calc.can_edit && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => navigate({ view: "calculator-builder", calcId: calc.calc_id })}
                      >
                        <Edit3 size={12} /> Edit
                      </Button>
                    )}
                    {calc.can_promote && (
                      <Button
                        size="sm"
                        variant="accent"
                        data-testid={`promote-btn-${calc.slug}`}
                        onClick={() => setPromoteTarget({ calc, kind: "publish" })}
                      >
                        <Send size={12} /> Share / Promote
                      </Button>
                    )}
                    {canUserAuthor && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={openingId === calc.calc_id || memberSpaces.length === 0}
                        onClick={() => void instantiateCalc(calc)}
                      >
                        {openingId === calc.calc_id ? "Opening…" : "Open in room"}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Archive ${calc.title}`}
                      onClick={() => void archivePersonal(calc)}
                    >
                      <Trash2 size={12} />
                    </Button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* TAB 2: Shared & Official Library (Division / Group / Space / Global) */}
      {tab === "shared" && (
        <section className="page-sec" aria-label="Shared and official calculators">
          {loadingLib ? (
            <div className="lbl" style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Loader2 size={14} className="animate-spin" /> Loading shared calculators…
            </div>
          ) : filteredShared.length === 0 ? (
            <div className="page-empty">
              <h2>No shared calculators found</h2>
              <p>Approved divisional, group, and firm-wide calculators appear here.</p>
            </div>
          ) : (
            <div className="sc-card-grid">
              {filteredShared.map((calc) => (
                <article key={calc.calc_id} className="sc-dir-card" data-testid={`shared-calc-card-${calc.slug}`}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                    <div style={{ minWidth: 0 }}>
                      <strong className="sc-dir-title">{calc.title}</strong>
                      <div className="lbl" style={{ marginTop: 2, display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                        <Badge variant="outline">{calc.scope_label}</Badge>
                        {calc.status === "deprecated" && <Badge variant="destructive">Deprecated</Badge>}
                        <span><code>{calc.slug}</code> · v{calc.active_version}</span>
                      </div>
                    </div>
                    <Badge variant="secondary">{calc.category}</Badge>
                  </div>

                  {calc.description && (
                    <div className="lbl" style={{ lineHeight: 1.45 }}>
                      {calc.description.length > 130 ? `${calc.description.slice(0, 130)}…` : calc.description}
                    </div>
                  )}

                  {calc.headline.length > 0 && (
                    <div className="sc-chat-metrics">
                      {calc.headline.slice(0, 3).map((h, i) => (
                        <div key={i} className={cn("sc-chat-metric", h.tone && `tone-${h.tone}`)}>
                          <div className="lbl">{h.label}</div>
                          <div className="sc-chat-metric-val">{h.text}</div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <Badge variant={calc.effectively_agent_discoverable ? "accent" : "outline"}>
                      <Bot size={11} />
                      {calc.effectively_agent_discoverable
                        ? "Agent discoverable"
                        : calc.agent_discoverable
                          ? "Discovery paused (admin flag)"
                          : "Manual use only"}
                    </Badge>
                    {calc.can_manage && (
                      <button
                        type="button"
                        className="link-btn"
                        style={{ fontSize: 11.5 }}
                        disabled={togglingId === calc.calc_id}
                        onClick={() => void toggleDiscoverable(calc)}
                      >
                        {calc.agent_discoverable ? "Pause discovery" : "Request agent discovery"}
                      </button>
                    )}
                  </div>

                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: "auto", paddingTop: 4 }}>
                    <Button
                      size="sm"
                      variant="accent"
                      disabled={openingId === calc.calc_id || memberSpaces.length === 0}
                      onClick={() => void instantiateCalc(calc)}
                    >
                      {openingId === calc.calc_id ? "Opening…" : "Open in room"}
                    </Button>
                    {canUserAuthor && (
                      <Button size="sm" variant="outline" onClick={() => void forkToPersonal(calc)}>
                        <Copy size={12} /> Customize copy
                      </Button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* TAB 3: Saved Room Calculators */}
      {tab === "rooms" && (
        <section className="page-sec" aria-label="Room calculators">
          {loadingItems ? (
            <div className="lbl" style={{ display: "flex", alignItems: "center", gap: 8, padding: "12px 0" }}>
              <Loader2 size={14} className="animate-spin" /> Loading room calculators…
            </div>
          ) : filteredRooms.length === 0 ? (
            <div className="page-empty">
              <h2>{items.length === 0 ? "No room calculators yet" : "No calculators match your filter"}</h2>
              <p>
                {items.length === 0
                  ? "Open a calculator from the library into a room, or build a custom one."
                  : "Try clearing the search box or switching rooms."}
              </p>
            </div>
          ) : (
            <div className="sc-card-grid">
              {filteredRooms.map((sc) => (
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
                        {sc.cases_count > 0
                          ? ` · ${sc.cases_count} saved ${sc.cases_count === 1 ? "case" : "cases"}`
                          : ""}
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
                          <div className="sc-chat-metric-val">{h.text}</div>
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
      )}

      {/* TAB 4: Promotion Approval Requests */}
      {tab === "promotions" && (
        <section className="page-sec" aria-label="Calculator promotion approvals">
          {promotions.length === 0 ? (
            <div className="page-empty">
              <h2>No promotion requests</h2>
              <p>When you share a personal calculator for divisional or firm-wide approval, its progress shows up here.</p>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {promotions.map((pr) => (
                <div key={pr.request_id} className="policy-card" data-testid={`promo-row-${pr.request_id}`}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <ShieldCheck size={14} style={{ color: "var(--brand-accent)" }} />
                      <strong style={{ fontSize: 13.5 }}>{pr.title}</strong>
                      <Badge variant="outline">{pr.target_scope_label}</Badge>
                      <span className="lbl"><code>{pr.target_slug}</code></span>
                      {pr.desired_agent_discoverable && <Badge variant="accent">Agent discoverable</Badge>}
                    </div>
                    <Badge
                      variant={
                        pr.status === "applied"
                          ? "accent"
                          : pr.status === "declined" || pr.status === "expired"
                            ? "destructive"
                            : "outline"
                      }
                    >
                      {pr.status}
                    </Badge>
                  </div>
                  <div className="lbl" style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                    <span>Requested by {pr.requested_by_name || pr.requested_by}</span>
                    <span>· {dateTime(pr.created_at)}</span>
                    {pr.status === "pending" && (
                      <span>
                        · Stage {pr.current_stage + 1} of {Math.max(1, pr.stages.length)}
                      </span>
                    )}
                  </div>
                  {pr.rationale && <div style={{ fontSize: 13 }}>{pr.rationale}</div>}
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <Button size="sm" variant="outline" onClick={() => setReviewPromoId(pr.request_id)}>
                      {pr.can_decide ? "Review & decide" : "Inspect snapshot"}
                    </Button>
                    {pr.status === "pending" && pr.requested_by === me.principal_id && (
                      <Button size="sm" variant="ghost" onClick={() => void withdrawPromotion(pr)}>
                        Withdraw
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {pickerOpen && (
        <TemplatePickerModal
          spaces={spaces}
          onClose={() => setPickerOpen(false)}
          onCreated={(id) => navigate({ view: "scenario", scenarioId: id })}
        />
      )}

      {promoteTarget && (
        <PromoteCalculatorModal
          calculator={promoteTarget.calc}
          requestKind={promoteTarget.kind}
          spaces={spaces}
          divisions={library?.divisions ?? []}
          groups={library?.groups ?? []}
          agentsEnabled={effectiveAgentsOn}
          onClose={() => setPromoteTarget(null)}
          onSubmitted={loadAll}
        />
      )}

      {reviewPromoId && (
        <CalculatorPromotionReviewModal
          requestId={reviewPromoId}
          onClose={() => setReviewPromoId(null)}
          onDecided={loadAll}
        />
      )}
    </Page>
  );
}
