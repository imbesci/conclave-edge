import {
  BadgeCheck,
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
import { type Dispatch, type SetStateAction, useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { ApiError, invalidateSpaceCache, type Person, type Space } from "@/lib/api";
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
import { Page } from "../ui/Page";
import { Badge, Button } from "../ui/primitives";
import { CalculatorPromotionReviewModal } from "./CalculatorPromotionReviewModal";
import { PromoteCalculatorModal } from "./PromoteCalculatorModal";
import { TemplatePickerModal } from "./TemplatePickerModal";
import { HeadlineMetrics, SC_CARD_GRID, SC_DIR_CARD, SC_SWITCH, ScBanner } from "./ui";
import type { AppRoute } from "@/lib/router";

type DirTab = "personal" | "shared" | "rooms" | "promotions";

function useCalculatorLibrary() {
  const [library, setLibrary] = useState<LibraryListResponse | null>(null);
  const [items, setItems] = useState<ScenarioSummary[]>([]);
  const [promotions, setPromotions] = useState<CalculatorPromotion[]>([]);
  const [loadingLib, setLoadingLib] = useState(true);
  const [loadingItems, setLoadingItems] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const loadAll = useCallback(() => {
    setLoadingLib(true);
    setLoadingItems(true);
    setError(null);
    void calculatorLibraryApi
      .list()
      .then(setLibrary)
      .catch((err) => setError((err as Error).message || "Could not load calculator library."))
      .finally(() => setLoadingLib(false));
    void scenariosApi
      .listAll()
      .then(setItems)
      .catch((err) => setError((err as Error).message || "Could not load room calculators."))
      .finally(() => setLoadingItems(false));
    void calculatorLibraryApi
      .listPromotions()
      .then(setPromotions)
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
  return { library, items, promotions, loadingLib, loadingItems, error, loadAll, personalCalcs, sharedCalcs };
}

type UseCalculatorSharingOptions = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  memberSpaces: Space[];
  defaultSpaceId: string;
  items: ScenarioSummary[];
  promotions: CalculatorPromotion[];
  loadAll: () => void;
  query: string;
  spaceFilter: string;
};

function useCalculatorSharing({
  navigate,
  memberSpaces,
  defaultSpaceId,
  items,
  promotions,
  loadAll,
  query,
  spaceFilter,
}: UseCalculatorSharingOptions) {
  const filteredRooms = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter(
      (item) =>
        (spaceFilter === "all" || item.space_id === spaceFilter) &&
        (!q || [item.title, item.description, item.space_name].some((s) => s.toLowerCase().includes(q))),
    );
  }, [items, query, spaceFilter]);
  const pendingPromotionsCount = useMemo(
    () => promotions.filter((p) => p.status === "pending").length,
    [promotions],
  );
  const [openingId, setOpeningId] = useState<string | null>(null);
  const instantiateCalc = async (calc: LibraryCalculatorSummary) => {
    const sid = spaceFilter !== "all" ? spaceFilter : defaultSpaceId || pickDefaultSpace(memberSpaces);
    if (!sid) return void toast.error("Join or create a room first.");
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
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [promoteTarget, setPromoteTarget] = useState<{
    calc: LibraryCalculatorSummary;
    kind: "publish" | "update" | "enable_discovery";
  } | null>(null);
  const toggleDiscoverable = async (calc: LibraryCalculatorSummary) => {
    const next = !calc.agent_discoverable;
    if (calc.scope !== "personal" && next) return setPromoteTarget({ calc, kind: "enable_discovery" });
    if (calc.scope !== "personal" && !next) {
      const ok = await confirmDialog({
        title: `Pause agent discovery for "${calc.title}"?`,
        body: "Agents will immediately stop discovering or running this shared calculator. Re-enabling discovery later requires approval.",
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
  return {
    filteredRooms,
    pendingPromotionsCount,
    openingId,
    instantiateCalc,
    togglingId,
    setTogglingId,
    promoteTarget,
    setPromoteTarget,
    toggleDiscoverable,
  };
}

function useCalculatorActions(
  navigate: (route: AppRoute, replace?: boolean) => void,
  onApprovalsChanged: (() => void) | undefined,
  loadAll: () => void,
  setTogglingId: Dispatch<SetStateAction<string | null>>,
) {
  const stopRequiring = async (calc: LibraryCalculatorSummary) => {
    const ok = await confirmDialog({
      title: `Stop requiring "${calc.title}"?`,
      body: `Agents can then work out ${calc.required_for?.join(", ")} another way, and answers are no longer marked. Requiring it again needs approval.`,
      confirm: "Stop requiring",
      danger: true,
    });
    if (!ok) return;
    setTogglingId(calc.calc_id);
    try {
      await calculatorLibraryApi.patch(calc.calc_id, { required_for: [] });
      toast.success(`"${calc.title}" is no longer required`);
      loadAll();
    } catch (err) {
      toast.error((err as Error).message || "Could not change it.");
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
    )
      return;
    try {
      await calculatorLibraryApi.archive(calc.calc_id);
      toast.success(`Archived "${calc.title}"`);
      loadAll();
    } catch (err) {
      toast.error((err as Error).message || "Could not archive calculator.");
    }
  };
  const [removingId, setRemovingId] = useState<string | null>(null);
  const removeRoomScenario = async (sc: ScenarioSummary) => {
    if (removingId) return;
    if (
      !(await confirmDialog({
        title: `Remove "${sc.title}" from ${sc.space_name}?`,
        body: "It will be removed from this room and agents here will no longer be able to use this room copy. Library calculators and exported Excel files are not removed.",
        confirm: "Remove",
        danger: true,
      }))
    )
      return;
    setRemovingId(sc.scenario_id);
    try {
      await scenariosApi.remove(sc.scenario_id);
      invalidateSpaceCache(sc.space_id);
      toast.success(`Removed "${sc.title}" from ${sc.space_name}`);
      loadAll();
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        invalidateSpaceCache(sc.space_id);
        toast.success(`Removed "${sc.title}" from ${sc.space_name}`);
        loadAll();
        return;
      }
      toast.error((err as Error).message || "Could not remove calculator.");
    } finally {
      setRemovingId(null);
    }
  };
  const withdrawPromotion = async (promo: CalculatorPromotion) => {
    try {
      await calculatorLibraryApi.cancelPromotion(promo.request_id, "Withdrawn by author");
      toast.success(`Withdrew promotion request for "${promo.title}"`);
      loadAll();
      onApprovalsChanged?.();
    } catch (err) {
      toast.error((err as Error).message || "Could not cancel promotion request.");
    }
  };
  return {
    stopRequiring,
    forkToPersonal,
    archivePersonal,
    removingId,
    removeRoomScenario,
    withdrawPromotion,
  };
}

type LibraryActionsProps = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  canUserAuthor: boolean;
  setPickerOpen: Dispatch<SetStateAction<boolean>>;
};

function LibraryActions({ navigate, canUserAuthor, setPickerOpen }: LibraryActionsProps) {
  return (
    <div className="flex gap-2 flex-wrap">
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
  );
}

type LibraryFiltersProps = {
  memberSpaces: Space[];
  defaultSpaceId: string;
  setDefaultSpaceId: Dispatch<SetStateAction<string>>;
  tab: DirTab;
  setTab: Dispatch<SetStateAction<DirTab>>;
  query: string;
  setQuery: Dispatch<SetStateAction<string>>;
  spaceFilter: string;
  setSpaceFilter: Dispatch<SetStateAction<string>>;
  tabs: { id: DirTab; label: string; count: number; show: boolean }[];
};

function LibraryFilters({
  memberSpaces,
  defaultSpaceId,
  setDefaultSpaceId,
  tab,
  setTab,
  query,
  setQuery,
  spaceFilter,
  setSpaceFilter,
  tabs,
}: LibraryFiltersProps) {
  return (
    <div className="page-filters flex items-center justify-between gap-2.5 flex-wrap mb-4">
      <div className="seg" role="tablist" aria-label="Calculator library sections">
        {tabs
          .filter((t) => t.show)
          .map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className={cn(tab === t.id && "on")}
              onClick={() => setTab(t.id)}
            >
              {t.label}
              {t.count > 0 && <span className="seg-count">{t.count}</span>}
            </button>
          ))}
      </div>

      <div className="flex items-center gap-2 flex-wrap min-w-0 max-sm:w-full max-sm:[&>.page-search]:flex-[1_1_180px] max-sm:[&>select]:flex-[1_1_140px] max-sm:[&>select]:!max-w-full">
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
            className="sc-select !w-auto !max-w-[210px] !h-8 !text-[12.5px]"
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
  );
}

type PersonalCalculatorsSectionProps = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  canUserAuthor: boolean;
  memberSpaces: Space[];
  loadingLib: boolean;
  personalCalcs: LibraryCalculatorSummary[];
  filteredPersonal: LibraryCalculatorSummary[];
  openingId: string | null;
  instantiateCalc: (calc: LibraryCalculatorSummary) => Promise<undefined>;
  togglingId: string | null;
  setPromoteTarget: Dispatch<
    SetStateAction<{ calc: LibraryCalculatorSummary; kind: "publish" | "update" | "enable_discovery" } | null>
  >;
  toggleDiscoverable: (calc: LibraryCalculatorSummary) => Promise<void>;
  archivePersonal: (calc: LibraryCalculatorSummary) => Promise<void>;
  effectiveAgentsOn: boolean;
};

function PersonalCalculatorsSection({
  navigate,
  canUserAuthor,
  memberSpaces,
  loadingLib,
  personalCalcs,
  filteredPersonal,
  openingId,
  instantiateCalc,
  togglingId,
  setPromoteTarget,
  toggleDiscoverable,
  archivePersonal,
  effectiveAgentsOn,
}: PersonalCalculatorsSectionProps) {
  return (
    <section className="page-sec" aria-label="My personal calculators">
      {loadingLib ? (
        <div className="lbl flex items-center gap-2">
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
        <div className={SC_CARD_GRID}>
          {filteredPersonal.map((calc) => (
            <article
              key={calc.calc_id}
              className={SC_DIR_CARD}
              data-testid={`personal-calc-card-${calc.slug}`}
            >
              <div className="flex justify-between items-start gap-2">
                <div className="min-w-0">
                  <strong className="text-sm font-semibold [overflow-wrap:anywhere]">{calc.title}</strong>
                  <div className="lbl mt-0.5 flex items-center gap-1.5 flex-wrap">
                    <span className="inline-flex items-center gap-[3px]">
                      <Lock size={11} /> Only you
                    </span>
                    <span>
                      · <code>{calc.slug}</code> · v{calc.active_version}
                    </span>
                  </div>
                </div>
                <Badge variant="outline">{calc.category}</Badge>
              </div>

              {calc.description && (
                <div className="lbl leading-[1.45]">
                  {calc.description.length > 130 ? `${calc.description.slice(0, 130)}…` : calc.description}
                </div>
              )}

              <HeadlineMetrics items={calc.headline} max={3} />

              <div
                className={cn(
                  "flex items-center justify-between gap-2 px-2.5 py-[7px] rounded-[7px] border border-[var(--line)]",
                  calc.agent_discoverable && "bg-[var(--accent-bg)]",
                )}
              >
                <div className="flex flex-col gap-px min-w-0">
                  <span className="text-xs font-[550] inline-flex items-center gap-[5px]">
                    <Bot size={13} /> Agent discoverable
                  </span>
                  <span className="lbl text-[11px]">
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
                  className={SC_SWITCH}
                  disabled={togglingId === calc.calc_id}
                  onClick={() => void toggleDiscoverable(calc)}
                >
                  {calc.agent_discoverable ? "On" : "Off"}
                </button>
              </div>

              {calc.pending_promotion && (
                <div className="lbl text-[11.5px] !text-[var(--brand-accent)]">
                  Pending approval → {calc.pending_promotion.target_scope} (
                  {calc.pending_promotion.target_slug})
                </div>
              )}

              <div className="flex gap-1.5 flex-wrap mt-auto pt-1">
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
  );
}

type SharedCalculatorsSectionProps = {
  canUserAuthor: boolean;
  memberSpaces: Space[];
  loadingLib: boolean;
  filteredShared: LibraryCalculatorSummary[];
  openingId: string | null;
  instantiateCalc: (calc: LibraryCalculatorSummary) => Promise<undefined>;
  togglingId: string | null;
  setPromoteTarget: Dispatch<
    SetStateAction<{ calc: LibraryCalculatorSummary; kind: "publish" | "update" | "enable_discovery" } | null>
  >;
  toggleDiscoverable: (calc: LibraryCalculatorSummary) => Promise<void>;
  stopRequiring: (calc: LibraryCalculatorSummary) => Promise<void>;
  forkToPersonal: (calc: LibraryCalculatorSummary) => Promise<void>;
};

function SharedCalculatorsSection({
  canUserAuthor,
  memberSpaces,
  loadingLib,
  filteredShared,
  openingId,
  instantiateCalc,
  togglingId,
  setPromoteTarget,
  toggleDiscoverable,
  stopRequiring,
  forkToPersonal,
}: SharedCalculatorsSectionProps) {
  return (
    <section className="page-sec" aria-label="Shared and official calculators">
      {loadingLib ? (
        <div className="lbl flex items-center gap-2">
          <Loader2 size={14} className="animate-spin" /> Loading shared calculators…
        </div>
      ) : filteredShared.length === 0 ? (
        <div className="page-empty">
          <h2>No shared calculators found</h2>
          <p>Approved divisional, group, and firm-wide calculators appear here.</p>
        </div>
      ) : (
        <div className={SC_CARD_GRID}>
          {filteredShared.map((calc) => (
            <article key={calc.calc_id} className={SC_DIR_CARD} data-testid={`shared-calc-card-${calc.slug}`}>
              <div className="flex justify-between items-start gap-2">
                <div className="min-w-0">
                  <strong className="text-sm font-semibold [overflow-wrap:anywhere]">{calc.title}</strong>
                  <div className="lbl mt-0.5 flex gap-1.5 flex-wrap items-center">
                    <Badge variant="outline">{calc.scope_label}</Badge>
                    {calc.status === "deprecated" && <Badge variant="destructive">Deprecated</Badge>}
                    <span>
                      <code>{calc.slug}</code> · v{calc.active_version}
                    </span>
                  </div>
                </div>
                <Badge variant="secondary">{calc.category}</Badge>
              </div>

              {calc.description && (
                <div className="lbl leading-[1.45]">
                  {calc.description.length > 130 ? `${calc.description.slice(0, 130)}…` : calc.description}
                </div>
              )}

              <HeadlineMetrics items={calc.headline} max={3} />

              <div className="flex items-center justify-between gap-2">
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
                    className="link-btn text-[11.5px]"
                    disabled={togglingId === calc.calc_id}
                    onClick={() => void toggleDiscoverable(calc)}
                  >
                    {calc.agent_discoverable ? "Pause discovery" : "Request agent discovery"}
                  </button>
                )}
              </div>
              {(Boolean(calc.required_for?.length) ||
                (calc.agent_discoverable && calc.can_manage && canUserAuthor)) && (
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="flex gap-1.5 flex-wrap min-w-0">
                    {calc.required_for?.map((f) => (
                      <Badge key={f} variant="accent">
                        <BadgeCheck size={11} /> Required for {f}
                      </Badge>
                    ))}
                  </span>
                  {calc.can_manage && (
                    <span className="flex gap-2.5">
                      {calc.agent_discoverable && canUserAuthor && (
                        <button
                          type="button"
                          className="link-btn text-[11.5px]"
                          onClick={() => setPromoteTarget({ calc, kind: "enable_discovery" })}
                        >
                          {calc.required_for?.length ? "Change" : "Make required for a figure"}
                        </button>
                      )}
                      {Boolean(calc.required_for?.length) && (
                        <button
                          type="button"
                          className="link-btn text-[11.5px]"
                          disabled={togglingId === calc.calc_id}
                          onClick={() => void stopRequiring(calc)}
                        >
                          Stop requiring
                        </button>
                      )}
                    </span>
                  )}
                </div>
              )}

              <div className="flex gap-1.5 flex-wrap mt-auto pt-1">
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
  );
}

type RoomCalculatorsSectionProps = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  items: ScenarioSummary[];
  loadingItems: boolean;
  filteredRooms: ScenarioSummary[];
  removingId: string | null;
  removeRoomScenario: (sc: ScenarioSummary) => Promise<void>;
};

function RoomCalculatorsSection({
  navigate,
  items,
  loadingItems,
  filteredRooms,
  removingId,
  removeRoomScenario,
}: RoomCalculatorsSectionProps) {
  return (
    <section className="page-sec" aria-label="Room calculators">
      {loadingItems ? (
        <div className="lbl flex items-center gap-2 py-3">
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
        <div className={SC_CARD_GRID}>
          {filteredRooms.map((sc) => (
            <article
              key={sc.scenario_id}
              className={cn(SC_DIR_CARD, "is-link hover:border-[var(--line-strong)]")}
            >
              <div className="flex justify-between items-start gap-2">
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    className="link-cover !text-sm !font-semibold [overflow-wrap:anywhere]"
                    onClick={() => navigate({ view: "scenario", scenarioId: sc.scenario_id })}
                  >
                    {sc.title}
                  </button>
                  <div className="lbl mt-0.5 [overflow-wrap:anywhere]">
                    {sc.space_name} · v{sc.version}
                    {sc.cases_count > 0
                      ? ` · ${sc.cases_count} saved ${sc.cases_count === 1 ? "case" : "cases"}`
                      : ""}
                  </div>
                </div>
                {sc.can_remove === true && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="above shrink-0"
                    aria-label={`Remove ${sc.title} from ${sc.space_name}`}
                    title="Remove from room"
                    disabled={removingId === sc.scenario_id}
                    onClick={() => void removeRoomScenario(sc)}
                  >
                    <Trash2 size={12} />
                  </Button>
                )}
              </div>
              {sc.description && (
                <div className="lbl leading-[1.45] [overflow-wrap:anywhere]">
                  {sc.description.length > 130 ? `${sc.description.slice(0, 130)}…` : sc.description}
                </div>
              )}
              <HeadlineMetrics items={sc.headline} max={3} />
              <div className="lbl mt-auto text-[11.5px] [overflow-wrap:anywhere]">
                {sc.saved_by_name ? `Updated by ${plainAuthor(sc.saved_by_name)} · ` : ""}
                {dateTime(sc.created_at)}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

type PromotionsSectionProps = {
  me: Person;
  promotions: CalculatorPromotion[];
  withdrawPromotion: (promo: CalculatorPromotion) => Promise<void>;
  setReviewPromoId: Dispatch<SetStateAction<string | null>>;
};

function PromotionsSection({ me, promotions, withdrawPromotion, setReviewPromoId }: PromotionsSectionProps) {
  return (
    <section className="page-sec" aria-label="Calculator promotion approvals">
      {promotions.length === 0 ? (
        <div className="page-empty">
          <h2>No promotion requests</h2>
          <p>
            When you share a personal calculator for divisional or firm-wide approval, its progress shows up
            here.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {promotions.map((pr) => (
            <div key={pr.request_id} className="policy-card" data-testid={`promo-row-${pr.request_id}`}>
              <div className="flex justify-between items-center gap-2 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap">
                  <ShieldCheck size={14} className="text-[var(--brand-accent)]" />
                  <strong className="text-[13.5px]">{pr.title}</strong>
                  <Badge variant="outline">{pr.target_scope_label}</Badge>
                  <span className="lbl">
                    <code>{pr.target_slug}</code>
                  </span>
                  {pr.desired_agent_discoverable && <Badge variant="accent">Agent discoverable</Badge>}
                  {pr.desired_required_for?.map((f) => (
                    <Badge key={f} variant="accent">
                      Required for {f}
                    </Badge>
                  ))}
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
              <div className="lbl flex gap-2.5 flex-wrap">
                <span>Requested by {pr.requested_by_name || pr.requested_by}</span>
                <span>· {dateTime(pr.created_at)}</span>
                {pr.status === "pending" && (
                  <span>
                    · Stage {pr.current_stage + 1} of {Math.max(1, pr.stages.length)}
                  </span>
                )}
              </div>
              {pr.rationale && <div className="text-[13px]">{pr.rationale}</div>}
              <div className="flex gap-2 flex-wrap">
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
  );
}

export function ScenariosView({
  me,
  spaces,
  navigate,
  onApprovalsChanged,
}: FeatureViewProps & { onApprovalsChanged?: () => void }) {
  const canAgentUse = useFeature("calculators");
  const canUserAuthor = useFeature("calculators");
  const memberSpaces = useMemo(() => spaces.filter((s) => s.member && !s.archived_at), [spaces]);
  const [defaultSpaceId, setDefaultSpaceId] = useState(() => pickDefaultSpace(memberSpaces));
  useEffect(() => {
    if (!defaultSpaceId && memberSpaces[0]) setDefaultSpaceId(pickDefaultSpace(memberSpaces));
  }, [defaultSpaceId, memberSpaces]);
  const { library, items, promotions, loadingLib, loadingItems, error, loadAll, personalCalcs, sharedCalcs } =
    useCalculatorLibrary();
  const [tab, setTab] = useState<DirTab>("personal");
  useEffect(() => {
    if (!canUserAuthor && tab === "personal" && !loadingLib && personalCalcs.length === 0) setTab("shared");
  }, [canUserAuthor, tab, loadingLib, personalCalcs.length]);
  const [query, setQuery] = useState("");
  const matchesQuery = useCallback(
    (c: LibraryCalculatorSummary) => {
      const q = query.trim().toLowerCase();
      if (!q) return true;
      return [c.title, c.slug, c.description, c.when_to_use, c.category].some((s) =>
        s.toLowerCase().includes(q),
      );
    },
    [query],
  );
  const filteredPersonal = useMemo(() => personalCalcs.filter(matchesQuery), [personalCalcs, matchesQuery]);
  const filteredShared = useMemo(() => sharedCalcs.filter(matchesQuery), [sharedCalcs, matchesQuery]);
  const [spaceFilter, setSpaceFilter] = useState("all");
  const {
    filteredRooms,
    pendingPromotionsCount,
    openingId,
    instantiateCalc,
    togglingId,
    setTogglingId,
    promoteTarget,
    setPromoteTarget,
    toggleDiscoverable,
  } = useCalculatorSharing({
    navigate,
    memberSpaces,
    defaultSpaceId,
    items,
    promotions,
    loadAll,
    query,
    spaceFilter,
  });
  const {
    stopRequiring,
    forkToPersonal,
    archivePersonal,
    removingId,
    removeRoomScenario,
    withdrawPromotion,
  } = useCalculatorActions(navigate, onApprovalsChanged, loadAll, setTogglingId);
  const effectiveAgentsOn = canAgentUse && (library?.agents_enabled ?? true);
  const tabs: { id: DirTab; label: string; count: number; show: boolean }[] = [
    {
      id: "personal",
      label: "My calculators",
      count: personalCalcs.length,
      show: canUserAuthor || personalCalcs.length > 0,
    },
    { id: "shared", label: "Shared & official", count: sharedCalcs.length, show: true },
    { id: "rooms", label: "Room calculators", count: items.length, show: true },
    { id: "promotions", label: "Approvals", count: pendingPromotionsCount, show: true },
  ];
  const [reviewPromoId, setReviewPromoId] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  return (
    <Page
      title="Calculators"
      testId="scenarios-directory"
      busy={loadingLib || loadingItems}
      actions={
        <LibraryActions navigate={navigate} canUserAuthor={canUserAuthor} setPickerOpen={setPickerOpen} />
      }
    >
      {!effectiveAgentsOn && (
        <ScBanner className="mb-3.5">
          <span>
            <strong>Calculators are disabled by platform policy.</strong> Once an admin enables{" "}
            <code>calculators</code>, calculators will be available here and to agents.
          </span>
        </ScBanner>
      )}

      <LibraryFilters
        memberSpaces={memberSpaces}
        defaultSpaceId={defaultSpaceId}
        setDefaultSpaceId={setDefaultSpaceId}
        tab={tab}
        setTab={setTab}
        query={query}
        setQuery={setQuery}
        spaceFilter={spaceFilter}
        setSpaceFilter={setSpaceFilter}
        tabs={tabs}
      />

      {error && (
        <div className="alert-box mb-3.5" role="alert">
          {error}
        </div>
      )}

      {tab === "personal" && (
        <PersonalCalculatorsSection
          navigate={navigate}
          canUserAuthor={canUserAuthor}
          memberSpaces={memberSpaces}
          loadingLib={loadingLib}
          personalCalcs={personalCalcs}
          filteredPersonal={filteredPersonal}
          openingId={openingId}
          instantiateCalc={instantiateCalc}
          togglingId={togglingId}
          setPromoteTarget={setPromoteTarget}
          toggleDiscoverable={toggleDiscoverable}
          archivePersonal={archivePersonal}
          effectiveAgentsOn={effectiveAgentsOn}
        />
      )}

      {tab === "shared" && (
        <SharedCalculatorsSection
          canUserAuthor={canUserAuthor}
          memberSpaces={memberSpaces}
          loadingLib={loadingLib}
          filteredShared={filteredShared}
          openingId={openingId}
          instantiateCalc={instantiateCalc}
          togglingId={togglingId}
          setPromoteTarget={setPromoteTarget}
          toggleDiscoverable={toggleDiscoverable}
          stopRequiring={stopRequiring}
          forkToPersonal={forkToPersonal}
        />
      )}

      {tab === "rooms" && (
        <RoomCalculatorsSection
          navigate={navigate}
          items={items}
          loadingItems={loadingItems}
          filteredRooms={filteredRooms}
          removingId={removingId}
          removeRoomScenario={removeRoomScenario}
        />
      )}

      {tab === "promotions" && (
        <PromotionsSection
          me={me}
          promotions={promotions}
          withdrawPromotion={withdrawPromotion}
          setReviewPromoId={setReviewPromoId}
        />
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
          onDecided={() => {
            loadAll();
            onApprovalsChanged?.();
          }}
        />
      )}
    </Page>
  );
}
