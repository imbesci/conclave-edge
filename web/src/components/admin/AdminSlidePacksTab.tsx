import {
  ChevronDown,
  ChevronRight,
  Download,
  Layers,
  Plus,
  Search,
  Sparkles,
  Star,
  Upload,
} from "lucide-react";
import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";

import type { Space } from "@/lib/api";
import {
  slidePacksApi,
  type LogoPosition,
  type SlidePack,
  type SlidePackDetail,
  type SlidePackScope,
  type SlidePacksListResponse,
} from "@/lib/slidePacks";
import { cn } from "@/lib/utils";
import { Badge, Button } from "../ui/primitives";
import { AdminAlertBanner, AdminEmptyState, AdminFilterBar, ConfirmDeleteAction } from "./AdminPrimitives";

function slugify(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

function formatBytes(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)} MB`;
  if (n >= 1_000) return `${Math.round(n / 1_000)} KB`;
  return `${n} B`;
}

type UseSlidePacksOptions = {
  spaces: Space[];
  res: SlidePacksListResponse | null;
  setRes: Dispatch<SetStateAction<SlidePacksListResponse | null>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string | null>>;
  setScope: Dispatch<SetStateAction<SlidePackScope>>;
  setDivisionId: Dispatch<SetStateAction<string>>;
  setGroupId: Dispatch<SetStateAction<string>>;
};

function useSlidePacks({
  spaces,
  res,
  setRes,
  setLoading,
  setError,
  setScope,
  setDivisionId,
  setGroupId,
}: UseSlidePacksOptions): {
  load: () => Promise<void>;
  packs: SlidePack[];
  scopeFilter: "all" | SlidePackScope;
  setScopeFilter: Dispatch<SetStateAction<"all" | SlidePackScope>>;
  query: string;
  setQuery: Dispatch<SetStateAction<string>>;
  filtered: SlidePack[];
  counts: { all: number; global: number; division: number; group: number; space: number };
  canCreate: boolean;
} {
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await slidePacksApi.list();
      setRes(data);
      if (!data.can_manage_global) {
        if (data.manageable_divisions.length) {
          setScope("division");
          setDivisionId((cur) => cur || data.manageable_divisions[0]!.division_id);
        } else if (data.manageable_groups.length) {
          setScope("group");
          setGroupId((cur) => cur || data.manageable_groups[0]!.group_id);
        } else {
          setScope("space");
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load corporate slide packs.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => void load(), [load]);
  const packs = res?.slide_packs ?? [];
  const [scopeFilter, setScopeFilter] = useState<"all" | SlidePackScope>("all");
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return packs.filter((p) => {
      if (scopeFilter !== "all" && p.scope !== scopeFilter) return false;
      if (!q) return true;
      const hay =
        `${p.name} ${p.slug} ${p.scope_label} ${p.when_to_use} ${p.description} ${p.icon_categories.join(" ")}`.toLowerCase();
      return hay.includes(q);
    });
  }, [packs, scopeFilter, query]);
  const counts = useMemo(
    () => ({
      all: packs.length,
      global: packs.filter((p) => p.scope === "global").length,
      division: packs.filter((p) => p.scope === "division").length,
      group: packs.filter((p) => p.scope === "group").length,
      space: packs.filter((p) => p.scope === "space").length,
    }),
    [packs],
  );
  const canCreate = Boolean(
    res?.can_manage_global ||
    (res?.manageable_divisions.length ?? 0) > 0 ||
    (res?.manageable_groups.length ?? 0) > 0 ||
    spaces.length > 0,
  );
  return { load, packs, scopeFilter, setScopeFilter, query, setQuery, filtered, counts, canCreate };
}

type UseSlidePackActionsOptions = {
  setError: Dispatch<SetStateAction<string | null>>;
  load: () => Promise<void>;
  expandedId: string | null;
  setExpandedId: Dispatch<SetStateAction<string | null>>;
  details: Record<string, SlidePackDetail>;
  setDetails: Dispatch<SetStateAction<Record<string, SlidePackDetail>>>;
  setIconQuery: Dispatch<SetStateAction<string>>;
};

function useSlidePackActions({
  setError,
  load,
  expandedId,
  setExpandedId,
  details,
  setDetails,
  setIconQuery,
}: UseSlidePackActionsOptions) {
  async function toggleExpand(packId: string) {
    if (expandedId === packId) {
      setExpandedId(null);
      return;
    }
    setExpandedId(packId);
    setIconQuery("");
    if (!details[packId]) {
      try {
        const d = await slidePacksApi.get(packId);
        setDetails((cur) => ({ ...cur, [packId]: d }));
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load slide pack details.");
      }
    }
  }
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  async function handleSetDefault(pack: SlidePack, nextDefault: boolean) {
    setBusyId(pack.pack_id);
    setError(null);
    setNotice(null);
    try {
      await slidePacksApi.patchJson(pack.pack_id, {
        is_default: nextDefault,
        ...(nextDefault ? { enabled: true } : {}),
      });
      setNotice(
        nextDefault
          ? `"${pack.name}" is now the active default for ${pack.scope_label}.`
          : `Removed default status from "${pack.name}".`,
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update default slide pack.");
    } finally {
      setBusyId(null);
    }
  }
  async function handleToggleEnabled(pack: SlidePack) {
    setBusyId(pack.pack_id);
    setError(null);
    try {
      await slidePacksApi.patchJson(pack.pack_id, { enabled: !pack.enabled });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update slide pack.");
    } finally {
      setBusyId(null);
    }
  }
  async function handleArchive(pack: SlidePack) {
    setBusyId(pack.pack_id);
    setError(null);
    try {
      await slidePacksApi.archive(pack.pack_id);
      if (expandedId === pack.pack_id) setExpandedId(null);
      setNotice(`Archived "${pack.name}".`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to archive slide pack.");
    } finally {
      setBusyId(null);
    }
  }
  return { toggleExpand, notice, setNotice, busyId, handleSetDefault, handleToggleEnabled, handleArchive };
}

type SlidePacksHeaderProps = {
  canCreate: boolean;
  showCreate: boolean;
  setShowCreate: Dispatch<SetStateAction<boolean>>;
};

function SlidePacksHeader({ canCreate, showCreate, setShowCreate }: SlidePacksHeaderProps) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="max-w-[680px]">
        <h2 className="m-0 text-[15px] font-semibold text-[var(--text)]">Corporate Slide Packs</h2>
        <p className="mt-1 mb-0 text-[13px] text-[var(--muted-text)]">
          Upload your company&apos;s official <code>.pptx</code> or <code>.potx</code> slide packs once.
          Conclave automatically indexes their Slide Masters, layouts, theme colors, fonts, and
          accessibility-labeled corporate icons — and applies the active default (Space &gt; Group &gt;
          Division &gt; Firm) whenever an agent creates a PowerPoint deck.
        </p>
      </div>
      {canCreate && (
        <Button variant="default" size="sm" onClick={() => setShowCreate((v) => !v)}>
          <Plus size={14} />
          {showCreate ? "Cancel" : "Upload slide pack"}
        </Button>
      )}
    </div>
  );
}

type PackNameFieldProps = {
  name: string;
  setName: Dispatch<SetStateAction<string>>;
  setSlug: Dispatch<SetStateAction<string>>;
  slugEdited: boolean;
};

function PackNameField({ name, setName, setSlug, slugEdited }: PackNameFieldProps) {
  return (
    <label className="flex flex-col gap-1 text-[12px] text-[var(--muted-text)]">
      <span>Pack name *</span>
      <input
        required
        className="inp"
        placeholder="e.g. Acme Corporate Master"
        value={name}
        onChange={(e) => {
          const v = e.target.value;
          setName(v);
          if (!slugEdited) setSlug(slugify(v));
        }}
      />
    </label>
  );
}

type PackDivisionFieldProps = {
  res: SlidePacksListResponse | null;
  divisionId: string;
  setDivisionId: Dispatch<SetStateAction<string>>;
};

function PackDivisionField({ res, divisionId, setDivisionId }: PackDivisionFieldProps) {
  return (
    <label className="flex flex-col gap-1 text-[12px] text-[var(--muted-text)]">
      <span>Division *</span>
      <select className="inp" required value={divisionId} onChange={(e) => setDivisionId(e.target.value)}>
        <option value="">Select division…</option>
        {(res?.manageable_divisions ?? []).map((d) => (
          <option key={d.division_id} value={d.division_id}>
            {d.name}
          </option>
        ))}
      </select>
    </label>
  );
}

type PackGroupFieldProps = {
  res: SlidePacksListResponse | null;
  groupId: string;
  setGroupId: Dispatch<SetStateAction<string>>;
};

function PackGroupField({ res, groupId, setGroupId }: PackGroupFieldProps) {
  return (
    <label className="flex flex-col gap-1 text-[12px] text-[var(--muted-text)]">
      <span>Group *</span>
      <select className="inp" required value={groupId} onChange={(e) => setGroupId(e.target.value)}>
        <option value="">Select group…</option>
        {(res?.manageable_groups ?? []).map((g) => (
          <option key={g.group_id} value={g.group_id}>
            {g.display_name}
          </option>
        ))}
      </select>
    </label>
  );
}

type PackSpaceFieldProps = { spaces: Space[]; spaceId: string; setSpaceId: Dispatch<SetStateAction<string>> };

function PackSpaceField({ spaces, spaceId, setSpaceId }: PackSpaceFieldProps) {
  return (
    <label className="flex flex-col gap-1 text-[12px] text-[var(--muted-text)]">
      <span>Space *</span>
      <select className="inp" required value={spaceId} onChange={(e) => setSpaceId(e.target.value)}>
        <option value="">Select space…</option>
        {spaces.map((s) => (
          <option key={s.space_id} value={s.space_id}>
            {s.name} ({s.kind})
          </option>
        ))}
      </select>
    </label>
  );
}

type LogoPlacementFieldProps = {
  logoPosition: LogoPosition;
  setLogoPosition: Dispatch<SetStateAction<LogoPosition>>;
};

function LogoPlacementField({ logoPosition, setLogoPosition }: LogoPlacementFieldProps) {
  return (
    <label className="flex flex-col gap-1 text-[12px] text-[var(--muted-text)]">
      <span>Logo placement</span>
      <select
        className="inp"
        value={logoPosition}
        onChange={(e) => setLogoPosition(e.target.value as LogoPosition)}
      >
        <option value="top_right">Top right</option>
        <option value="top_left">Top left</option>
        <option value="bottom_right">Bottom right</option>
        <option value="bottom_left">Bottom left</option>
        <option value="none">Do not overlay logo (template already has one)</option>
      </select>
    </label>
  );
}

type SlidePackFilterBarProps = {
  scopeFilter: "all" | SlidePackScope;
  setScopeFilter: Dispatch<SetStateAction<"all" | SlidePackScope>>;
  query: string;
  setQuery: Dispatch<SetStateAction<string>>;
  counts: { all: number; global: number; division: number; group: number; space: number };
};

function SlidePackFilterBar({
  scopeFilter,
  setScopeFilter,
  query,
  setQuery,
  counts,
}: SlidePackFilterBarProps) {
  return (
    <AdminFilterBar
      statusLabel="Slide pack scope"
      status={scopeFilter}
      onStatusChange={setScopeFilter}
      statusTabs={[
        { id: "all", label: "All", count: counts.all },
        { id: "global", label: "Firm", count: counts.global },
        { id: "division", label: "Division", count: counts.division },
        { id: "group", label: "Group", count: counts.group },
        { id: "space", label: "Space", count: counts.space },
      ]}
      search={query}
      onSearchChange={setQuery}
      searchPlaceholder="Filter by name, slug, or icon category…"
    />
  );
}

type SlidePackListProps = {
  filtered: SlidePack[];
  expandedId: string | null;
  details: Record<string, SlidePackDetail>;
  iconQuery: string;
  setIconQuery: Dispatch<SetStateAction<string>>;
  toggleExpand: (packId: string) => Promise<void>;
  busyId: string | null;
  handleSetDefault: (pack: SlidePack, nextDefault: boolean) => Promise<void>;
  handleToggleEnabled: (pack: SlidePack) => Promise<void>;
  handleArchive: (pack: SlidePack) => Promise<void>;
};

type SlidePackCardHeaderProps = {
  toggleExpand: (packId: string) => Promise<void>;
  busyId: string | null;
  handleSetDefault: (pack: SlidePack, nextDefault: boolean) => Promise<void>;
  handleToggleEnabled: (pack: SlidePack) => Promise<void>;
  handleArchive: (pack: SlidePack) => Promise<void>;
  pack: SlidePack;
  expanded: boolean;
  swatches: [string, string][];
};

function SlidePackCardHeader({
  toggleExpand,
  busyId,
  handleSetDefault,
  handleToggleEnabled,
  handleArchive,
  pack,
  expanded,
  swatches,
}: SlidePackCardHeaderProps) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-left text-[14px] font-semibold text-[var(--text)] hover:underline"
            onClick={() => void toggleExpand(pack.pack_id)}
          >
            {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            <span>{pack.name}</span>
          </button>
          <code className="rounded bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[11px] text-[var(--muted-text)]">
            {pack.slug}
          </code>
          <Badge variant="secondary">{pack.scope_label}</Badge>
          {pack.is_default && pack.enabled && !pack.epoch_restricted && (
            <Badge variant="accent">
              <Star size={11} className="mr-1 inline" />
              Default
            </Badge>
          )}
          {pack.epoch_restricted && (
            <Badge
              variant="warning"
              title="A new member joined after this room pack was uploaded; re-upload or re-confirm Default to restore it for room tasks"
            >
              Epoch-restricted
            </Badge>
          )}
          {!pack.enabled && <Badge variant="warning">Disabled</Badge>}
        </div>

        {(pack.when_to_use || pack.description) && (
          <p className="mt-1 mb-0 text-[13px] text-[var(--muted-text)]">
            {pack.when_to_use || pack.description}
          </p>
        )}

        <div className="mt-2 flex flex-wrap items-center gap-3 text-[12px] text-[var(--muted-text)]">
          <span>
            {pack.template_filename} ({formatBytes(pack.template_size_bytes)})
          </span>
          <span>· {pack.layout_count} layouts</span>
          <span>· {pack.sample_slide_count} sample slides</span>
          <span className="inline-flex items-center gap-1 text-[var(--text)]">
            <Sparkles size={12} />
            {pack.icon_count} corporate icons
          </span>
          {pack.theme_summary?.heading_font && (
            <span>
              · {pack.theme_summary.heading_font}
              {pack.theme_summary.body_font &&
              pack.theme_summary.body_font !== pack.theme_summary.heading_font
                ? ` / ${pack.theme_summary.body_font}`
                : ""}
            </span>
          )}
          {swatches.length > 0 && (
            <span className="inline-flex items-center gap-1" title="Extracted corporate theme palette">
              {swatches.map(([slot, hex]) => (
                <span
                  key={slot}
                  title={`${slot}: #${hex}`}
                  className="inline-block h-3.5 w-3.5 rounded-full border border-[var(--line-strong)]"
                  style={{ backgroundColor: `#${hex}` }}
                />
              ))}
            </span>
          )}
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
        {pack.can_edit && (
          <Button
            size="sm"
            variant={pack.is_default ? "outline" : "ghost"}
            disabled={busyId === pack.pack_id}
            onClick={() => void handleSetDefault(pack, !pack.is_default)}
          >
            <Star size={13} />
            {pack.is_default ? "Default" : "Set default"}
          </Button>
        )}
        {pack.can_edit && (
          <Button
            size="sm"
            variant="ghost"
            disabled={busyId === pack.pack_id}
            onClick={() => void handleToggleEnabled(pack)}
          >
            {pack.enabled ? "Disable" : "Enable"}
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          title="Download original template"
          onClick={() => void slidePacksApi.download(pack.pack_id, pack.template_filename)}
        >
          <Download size={13} />
        </Button>
        {pack.can_edit && (
          <ConfirmDeleteAction
            busy={busyId === pack.pack_id}
            ariaLabel={`Archive ${pack.name}`}
            confirmLabel="Archive"
            onConfirm={() => handleArchive(pack)}
          />
        )}
      </div>
    </div>
  );
}

function SlidePackList({
  filtered,
  expandedId,
  details,
  iconQuery,
  setIconQuery,
  toggleExpand,
  busyId,
  handleSetDefault,
  handleToggleEnabled,
  handleArchive,
}: SlidePackListProps) {
  return (
    <div className="flex flex-col gap-3">
      {filtered.map((pack) => {
        const expanded = expandedId === pack.pack_id;
        const detail = details[pack.pack_id];
        const swatches = Object.entries(pack.theme_summary?.colors ?? {}).slice(0, 6);
        const allIcons = detail?.catalog?.icons ?? [];
        const filteredIcons = iconQuery.trim()
          ? allIcons.filter((ic) => {
              const q = iconQuery.trim().toLowerCase();
              return (
                ic.label.toLowerCase().includes(q) ||
                ic.id.toLowerCase().includes(q) ||
                (ic.alt_text ?? "").toLowerCase().includes(q) ||
                (ic.category ?? "").toLowerCase().includes(q)
              );
            })
          : allIcons;

        return (
          <div
            key={pack.pack_id}
            className={cn(
              "rounded-xl border border-[var(--line)] bg-[var(--card)] p-3.5",
              !pack.enabled && "opacity-70",
            )}
          >
            <SlidePackCardHeader
              toggleExpand={toggleExpand}
              busyId={busyId}
              handleSetDefault={handleSetDefault}
              handleToggleEnabled={handleToggleEnabled}
              handleArchive={handleArchive}
              pack={pack}
              expanded={expanded}
              swatches={swatches}
            />

            {expanded && (
              <div className="mt-3 flex flex-col gap-3 border-t border-[var(--line)] pt-3">
                {!detail ? (
                  <div className="text-[12px] text-[var(--muted-text)]">
                    Loading indexed layouts and corporate icons…
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap gap-2 text-[12px]">
                      {(detail.catalog.layouts ?? []).slice(0, 16).map((lay) => (
                        <span
                          key={lay.index}
                          className="rounded-md border border-[var(--line)] bg-[var(--surface-subtle)] px-2 py-0.5 text-[var(--text)]"
                        >
                          {lay.name} <span className="text-[var(--muted-text)]">({lay.role})</span>
                        </span>
                      ))}
                    </div>

                    <div className="flex flex-col gap-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[12px] font-medium text-[var(--text)]">
                          Indexed Accessible Corporate Icons ({allIcons.length})
                        </span>
                        {allIcons.length > 0 && (
                          <div className="relative w-[240px]">
                            <Search
                              size={12}
                              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--muted-text)]"
                            />
                            <input
                              className="h-[28px] w-full rounded-md border border-[var(--line-strong)] bg-[var(--card)] pl-7 pr-2 text-[12px] text-[var(--text)]"
                              placeholder="Search icons by label or alt text…"
                              value={iconQuery}
                              onChange={(e) => setIconQuery(e.target.value)}
                            />
                          </div>
                        )}
                      </div>
                      {allIcons.length === 0 ? (
                        <div className="text-[12px] text-[var(--muted-text)]">
                          No labeled icon shapes were detected in this pack (agents will use Conclave&apos;s
                          built-in vector icon library).
                        </div>
                      ) : (
                        <div className="flex max-h-[180px] flex-wrap gap-1.5 overflow-y-auto">
                          {filteredIcons.slice(0, 80).map((ic) => (
                            <span
                              key={ic.id}
                              title={ic.alt_text || ic.label}
                              className="inline-flex items-center gap-1 rounded-md border border-[var(--line)] bg-[var(--card)] px-2 py-0.5 text-[11px] text-[var(--text)]"
                            >
                              <span>{ic.label}</span>
                              <code className="text-[10px] text-[var(--muted-text)]">{ic.id}</code>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

type UseNewSlidePackOptions = {
  groupId: string;
  setError: Dispatch<SetStateAction<string | null>>;
  scope: SlidePackScope;
  divisionId: string;
  load: () => Promise<void>;
  setExpandedId: Dispatch<SetStateAction<string | null>>;
  setDetails: Dispatch<SetStateAction<Record<string, SlidePackDetail>>>;
  setNotice: Dispatch<SetStateAction<string | null>>;
  setSubmitting: Dispatch<SetStateAction<boolean>>;
  setShowCreate: Dispatch<SetStateAction<boolean>>;
  name: string;
  setName: Dispatch<SetStateAction<string>>;
  slug: string;
  setSlug: Dispatch<SetStateAction<string>>;
  setSlugEdited: Dispatch<SetStateAction<boolean>>;
  spaceId: string;
  whenToUse: string;
  setWhenToUse: Dispatch<SetStateAction<string>>;
};

function useNewSlidePack({
  groupId,
  setError,
  scope,
  divisionId,
  load,
  setExpandedId,
  setDetails,
  setNotice,
  setSubmitting,
  setShowCreate,
  name,
  setName,
  slug,
  setSlug,
  setSlugEdited,
  spaceId,
  whenToUse,
  setWhenToUse,
}: UseNewSlidePackOptions): {
  brandName: string;
  setBrandName: Dispatch<SetStateAction<string>>;
  footerText: string;
  setFooterText: Dispatch<SetStateAction<string>>;
  logoPosition: LogoPosition;
  setLogoPosition: Dispatch<SetStateAction<LogoPosition>>;
  isDefault: boolean;
  setIsDefault: Dispatch<SetStateAction<boolean>>;
  setTemplateFile: Dispatch<SetStateAction<File | null>>;
  setLogoLightFile: Dispatch<SetStateAction<File | null>>;
  setLogoDarkFile: Dispatch<SetStateAction<File | null>>;
  setFontFiles: Dispatch<SetStateAction<File[]>>;
  handleCreate: (e: FormEvent) => Promise<void>;
} {
  const [description, setDescription] = useState("");
  const [brandName, setBrandName] = useState("");
  const [footerText, setFooterText] = useState("");
  const [logoPosition, setLogoPosition] = useState<LogoPosition>("top_right");
  const [isDefault, setIsDefault] = useState(false);
  const [templateFile, setTemplateFile] = useState<File | null>(null);
  const [logoLightFile, setLogoLightFile] = useState<File | null>(null);
  const [logoDarkFile, setLogoDarkFile] = useState<File | null>(null);
  const [fontFiles, setFontFiles] = useState<File[]>([]);
  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!templateFile) {
      setError("Choose a .pptx or .potx template file.");
      return;
    }
    const cleanSlug = slug.trim() || slugify(name);
    if (!cleanSlug) {
      setError("Enter a name and slug for the slide pack.");
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const fd = new FormData();
      fd.append("template", templateFile, templateFile.name);
      if (logoLightFile) fd.append("logo_light", logoLightFile, logoLightFile.name);
      if (logoDarkFile) fd.append("logo_dark", logoDarkFile, logoDarkFile.name);
      for (const ff of fontFiles.slice(0, 4)) fd.append("fonts", ff, ff.name);
      fd.append("name", name.trim());
      fd.append("slug", cleanSlug);
      fd.append("scope", scope);
      if (scope === "division" && divisionId) fd.append("division_id", divisionId);
      if (scope === "group" && groupId) fd.append("group_id", groupId);
      if (scope === "space" && spaceId) fd.append("space_id", spaceId);
      fd.append("when_to_use", whenToUse.trim());
      fd.append("description", description.trim());
      fd.append("brand_name", brandName.trim());
      fd.append("footer_text", footerText.trim());
      fd.append("logo_position", logoPosition);
      fd.append("is_default", String(isDefault));
      fd.append("enabled", "true");

      const created = await slidePacksApi.create(fd);
      setDetails((cur) => ({ ...cur, [created.pack_id]: created }));
      setExpandedId(created.pack_id);
      setShowCreate(false);
      setName("");
      setSlug("");
      setSlugEdited(false);
      setWhenToUse("");
      setDescription("");
      setBrandName("");
      setFooterText("");
      setIsDefault(false);
      setTemplateFile(null);
      setLogoLightFile(null);
      setLogoDarkFile(null);
      setFontFiles([]);
      setNotice(
        `Uploaded "${created.name}" (${created.layout_count} layouts, ${created.icon_count} corporate icons indexed).`,
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload slide pack.");
    } finally {
      setSubmitting(false);
    }
  }
  return {
    brandName,
    setBrandName,
    footerText,
    setFooterText,
    logoPosition,
    setLogoPosition,
    isDefault,
    setIsDefault,
    setTemplateFile,
    setLogoLightFile,
    setLogoDarkFile,
    setFontFiles,
    handleCreate,
  };
}

export function AdminSlidePacksTab({ spaces }: { spaces: Space[] }) {
  const [groupId, setGroupId] = useState("");
  const [res, setRes] = useState<SlidePacksListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [scope, setScope] = useState<SlidePackScope>("global");
  const [divisionId, setDivisionId] = useState("");
  const { load, packs, scopeFilter, setScopeFilter, query, setQuery, filtered, counts, canCreate } =
    useSlidePacks({ spaces, res, setRes, setLoading, setError, setScope, setDivisionId, setGroupId });
  const [iconQuery, setIconQuery] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [details, setDetails] = useState<Record<string, SlidePackDetail>>({});
  const { toggleExpand, notice, setNotice, busyId, handleSetDefault, handleToggleEnabled, handleArchive } =
    useSlidePackActions({ setError, load, expandedId, setExpandedId, details, setDetails, setIconQuery });
  const [submitting, setSubmitting] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [spaceId, setSpaceId] = useState("");
  const [whenToUse, setWhenToUse] = useState("");
  const {
    brandName,
    setBrandName,
    footerText,
    setFooterText,
    logoPosition,
    setLogoPosition,
    isDefault,
    setIsDefault,
    setTemplateFile,
    setLogoLightFile,
    setLogoDarkFile,
    setFontFiles,
    handleCreate,
  } = useNewSlidePack({
    groupId,
    setError,
    scope,
    divisionId,
    load,
    setExpandedId,
    setDetails,
    setNotice,
    setSubmitting,
    setShowCreate,
    name,
    setName,
    slug,
    setSlug,
    setSlugEdited,
    spaceId,
    whenToUse,
    setWhenToUse,
  });
  return (
    <div className="flex flex-col gap-4" data-testid="admin-slide-packs-tab">
      <SlidePacksHeader canCreate={canCreate} showCreate={showCreate} setShowCreate={setShowCreate} />

      {error && (
        <AdminAlertBanner role="alert" onDismiss={() => setError(null)}>
          {error}
        </AdminAlertBanner>
      )}
      {notice && (
        <AdminAlertBanner tone="success" role="status" onDismiss={() => setNotice(null)}>
          {notice}
        </AdminAlertBanner>
      )}

      {showCreate && (
        <div className="rounded-xl border border-[var(--line)] bg-[var(--card)] p-4">
          <form className="flex flex-col gap-3" onSubmit={handleCreate}>
            <div className="flex items-center gap-2 text-[14px] font-semibold text-[var(--text)]">
              <Upload size={15} />
              <span>Register Corporate Slide Pack</span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <PackNameField name={name} setName={setName} setSlug={setSlug} slugEdited={slugEdited} />
              <label className="flex flex-col gap-1 text-[12px] text-[var(--muted-text)]">
                <span>Slug (used by agents) *</span>
                <input
                  required
                  className="inp font-mono"
                  placeholder="e.g. acme-master"
                  value={slug}
                  onChange={(e) => {
                    setSlugEdited(true);
                    setSlug(e.target.value.toLowerCase());
                  }}
                />
              </label>

              <label className="flex flex-col gap-1 text-[12px] text-[var(--muted-text)]">
                <span>Scope *</span>
                <select
                  className="inp"
                  value={scope}
                  onChange={(e) => setScope(e.target.value as SlidePackScope)}
                >
                  {res?.can_manage_global && <option value="global">Firm-wide (Global)</option>}
                  {(res?.manageable_divisions.length ?? 0) > 0 && <option value="division">Division</option>}
                  {(res?.manageable_groups.length ?? 0) > 0 && <option value="group">Group</option>}
                  {spaces.length > 0 && <option value="space">Specific Space</option>}
                </select>
              </label>

              {scope === "division" && (
                <PackDivisionField res={res} divisionId={divisionId} setDivisionId={setDivisionId} />
              )}

              {scope === "group" && <PackGroupField res={res} groupId={groupId} setGroupId={setGroupId} />}

              {scope === "space" && (
                <PackSpaceField spaces={spaces} spaceId={spaceId} setSpaceId={setSpaceId} />
              )}

              <label className="flex flex-col gap-1 text-[12px] text-[var(--muted-text)] sm:col-span-2">
                <span>When agents should pick this pack</span>
                <input
                  className="inp"
                  placeholder="e.g. Default for external client pitches and quarterly board updates"
                  value={whenToUse}
                  onChange={(e) => setWhenToUse(e.target.value)}
                />
              </label>

              <label className="flex flex-col gap-1 text-[12px] text-[var(--muted-text)]">
                <span>Brand name (optional)</span>
                <input
                  className="inp"
                  placeholder="e.g. Acme Capital"
                  value={brandName}
                  onChange={(e) => setBrandName(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1 text-[12px] text-[var(--muted-text)]">
                <span>Default slide footer (optional)</span>
                <input
                  className="inp"
                  placeholder="e.g. ACME CAPITAL — CONFIDENTIAL"
                  value={footerText}
                  onChange={(e) => setFooterText(e.target.value)}
                />
              </label>

              <label className="flex flex-col gap-1 text-[12px] text-[var(--muted-text)] sm:col-span-2">
                <span>PowerPoint template (.pptx or .potx) *</span>
                <input
                  type="file"
                  required
                  accept=".pptx,.potx"
                  onChange={(e) => setTemplateFile(e.target.files?.[0] ?? null)}
                />
              </label>

              <label className="flex flex-col gap-1 text-[12px] text-[var(--muted-text)]">
                <span>Light-background logo (.png / .jpg, optional)</span>
                <input
                  type="file"
                  accept=".png,.jpg,.jpeg"
                  onChange={(e) => setLogoLightFile(e.target.files?.[0] ?? null)}
                />
              </label>
              <label className="flex flex-col gap-1 text-[12px] text-[var(--muted-text)]">
                <span>Dark-background logo (.png / .jpg, optional)</span>
                <input
                  type="file"
                  accept=".png,.jpg,.jpeg"
                  onChange={(e) => setLogoDarkFile(e.target.files?.[0] ?? null)}
                />
              </label>

              <LogoPlacementField logoPosition={logoPosition} setLogoPosition={setLogoPosition} />
              <label className="flex flex-col gap-1 text-[12px] text-[var(--muted-text)]">
                <span>Custom chart fonts (.ttf / .otf, up to 4, optional)</span>
                <input
                  type="file"
                  multiple
                  accept=".ttf,.otf"
                  onChange={(e) => setFontFiles(Array.from(e.target.files ?? []).slice(0, 4))}
                />
              </label>
            </div>

            <label className="flex items-center gap-2 text-[13px] text-[var(--text)]">
              <input type="checkbox" checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} />
              <span>
                Set as default corporate slide pack for this scope (agents will use it automatically)
              </span>
            </label>

            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="ghost" size="sm" onClick={() => setShowCreate(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="default" size="sm" disabled={submitting}>
                {submitting ? "Indexing & saving…" : "Upload & index pack"}
              </Button>
            </div>
          </form>
        </div>
      )}

      <SlidePackFilterBar
        scopeFilter={scopeFilter}
        setScopeFilter={setScopeFilter}
        query={query}
        setQuery={setQuery}
        counts={counts}
      />

      {loading && !packs.length ? (
        <div className="py-6 text-center text-[13px] text-[var(--muted-text)]">Loading slide packs…</div>
      ) : filtered.length === 0 ? (
        <AdminEmptyState
          icon={<Layers size={22} />}
          title="No corporate slide packs yet"
          description="Upload your company's .pptx or .potx packs here so agents automatically inherit your masters, layouts, colors, and labeled corporate icons."
        />
      ) : (
        <SlidePackList
          filtered={filtered}
          expandedId={expandedId}
          details={details}
          iconQuery={iconQuery}
          setIconQuery={setIconQuery}
          toggleExpand={toggleExpand}
          busyId={busyId}
          handleSetDefault={handleSetDefault}
          handleToggleEnabled={handleToggleEnabled}
          handleArchive={handleArchive}
        />
      )}
    </div>
  );
}
