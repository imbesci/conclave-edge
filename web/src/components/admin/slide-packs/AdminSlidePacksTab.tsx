import { Layers, Plus, Upload } from "lucide-react";
import { type Dispatch, type SetStateAction, useState } from "react";

import type { Space } from "@/lib/api";
import type {
  SlidePack,
  SlidePackDetail,
  SlidePackScope,
  SlidePacksListResponse,
} from "@/lib/files/slide-packs";
import { Button } from "@/components/ui/Button";
import { AdminFilterBar } from "../shared/AdminPrimitives";
import { AdminEmptyState } from "../shared/AdminEmptyState";
import { AdminAlertBanner } from "../shared/AdminAlertBanner";
import { useSlidePacks } from "./useSlidePacks";
import { useSlidePackActions } from "./useSlidePackActions";
import { NewSlidePackFields } from "./NewSlidePackFields";
import { SlidePackList } from "./SlidePackList";
import { useNewSlidePack } from "./useNewSlidePack";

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

type SlidePackFilterBarProps = {
  slidePacks: ReturnType<typeof useSlidePacks>;
};

function SlidePackFilterBar({ slidePacks }: SlidePackFilterBarProps) {
  const { scopeFilter, setScopeFilter, query, setQuery, counts } = slidePacks;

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

type SlidePackFormProps = {
  spaces: Space[];
  groupId: string;
  setGroupId: Dispatch<SetStateAction<string>>;
  res: SlidePacksListResponse | null;
  scope: SlidePackScope;
  setScope: Dispatch<SetStateAction<SlidePackScope>>;
  divisionId: string;
  setDivisionId: Dispatch<SetStateAction<string>>;
  slidePackDraft: ReturnType<typeof useSlidePackDraft>;
};

function SlidePackForm({
  spaces,
  groupId,
  setGroupId,
  res,
  scope,
  setScope,
  divisionId,
  setDivisionId,
  slidePackDraft,
}: SlidePackFormProps) {
  const {
    submitting,
    setShowCreate,
    name,
    setName,
    slug,
    setSlug,
    slugEdited,
    setSlugEdited,
    spaceId,
    setSpaceId,
    whenToUse,
    setWhenToUse,
    newSlidePack,
  } = slidePackDraft;
  const { isDefault, setIsDefault, handleCreate } = newSlidePack;
  return (
    <div className="rounded-xl border border-[var(--line)] bg-[var(--card)] p-4">
      <form className="flex flex-col gap-3" onSubmit={handleCreate}>
        <div className="flex items-center gap-2 text-[14px] font-semibold text-[var(--text)]">
          <Upload size={15} />
          <span>Register Corporate Slide Pack</span>
        </div>

        <NewSlidePackFields
          spaces={spaces}
          groupId={groupId}
          setGroupId={setGroupId}
          res={res}
          scope={scope}
          setScope={setScope}
          divisionId={divisionId}
          setDivisionId={setDivisionId}
          name={name}
          setName={setName}
          slug={slug}
          setSlug={setSlug}
          slugEdited={slugEdited}
          setSlugEdited={setSlugEdited}
          spaceId={spaceId}
          setSpaceId={setSpaceId}
          whenToUse={whenToUse}
          setWhenToUse={setWhenToUse}
          newSlidePack={newSlidePack}
        />

        <label className="flex items-center gap-2 text-[13px] text-[var(--text)]">
          <input type="checkbox" checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} />
          <span>Set as default corporate slide pack for this scope (agents will use it automatically)</span>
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
  );
}

type UseSlidePackDraftOptions = {
  groupId: string;
  setError: Dispatch<SetStateAction<string | null>>;
  scope: SlidePackScope;
  divisionId: string;
  load: () => Promise<void>;
  setExpandedId: Dispatch<SetStateAction<string | null>>;
  setDetails: Dispatch<SetStateAction<Record<string, SlidePackDetail>>>;
  setNotice: Dispatch<SetStateAction<string | null>>;
};

function useSlidePackDraft({
  groupId,
  setError,
  scope,
  divisionId,
  load,
  setExpandedId,
  setDetails,
  setNotice,
}: UseSlidePackDraftOptions) {
  const [submitting, setSubmitting] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [spaceId, setSpaceId] = useState("");
  const [whenToUse, setWhenToUse] = useState("");
  const newSlidePack = useNewSlidePack({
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
  return {
    submitting,
    showCreate,
    setShowCreate,
    name,
    setName,
    slug,
    setSlug,
    slugEdited,
    setSlugEdited,
    spaceId,
    setSpaceId,
    whenToUse,
    setWhenToUse,
    newSlidePack,
  };
}

type SlidePackResultsProps = {
  loading: boolean;
  packs: SlidePack[];
  filtered: SlidePack[];
  iconQuery: string;
  setIconQuery: Dispatch<SetStateAction<string>>;
  expandedId: string | null;
  details: Record<string, SlidePackDetail>;
  slidePackActions: {
    toggleExpand: (packId: string) => Promise<void>;
    notice: string | null;
    setNotice: Dispatch<SetStateAction<string | null>>;
    busyId: string | null;
    handleSetDefault: (pack: SlidePack, nextDefault: boolean) => Promise<void>;
    handleToggleEnabled: (pack: SlidePack) => Promise<void>;
    handleArchive: (pack: SlidePack) => Promise<void>;
  };
};

function SlidePackResults({
  loading,
  packs,
  filtered,
  iconQuery,
  setIconQuery,
  expandedId,
  details,
  slidePackActions,
}: SlidePackResultsProps) {
  return (
    <>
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
          slidePackActions={slidePackActions}
        />
      )}
    </>
  );
}

export function AdminSlidePacksTab({ spaces }: { spaces: Space[] }) {
  const [groupId, setGroupId] = useState("");
  const [res, setRes] = useState<SlidePacksListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [scope, setScope] = useState<SlidePackScope>("global");
  const [divisionId, setDivisionId] = useState("");
  const slidePacks = useSlidePacks({
    spaces,
    res,
    setRes,
    setLoading,
    setError,
    setScope,
    setDivisionId,
    setGroupId,
  });
  const { load, packs, filtered, canCreate } = slidePacks;
  const [iconQuery, setIconQuery] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [details, setDetails] = useState<Record<string, SlidePackDetail>>({});
  const slidePackActions = useSlidePackActions({
    setError,
    load,
    expandedId,
    setExpandedId,
    details,
    setDetails,
    setIconQuery,
  });
  const { notice, setNotice } = slidePackActions;
  const slidePackDraft = useSlidePackDraft({
    groupId,
    setError,
    scope,
    divisionId,
    load,
    setExpandedId,
    setDetails,
    setNotice,
  });
  const { showCreate, setShowCreate } = slidePackDraft;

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
        <SlidePackForm
          spaces={spaces}
          groupId={groupId}
          setGroupId={setGroupId}
          res={res}
          scope={scope}
          setScope={setScope}
          divisionId={divisionId}
          setDivisionId={setDivisionId}
          slidePackDraft={slidePackDraft}
        />
      )}

      <SlidePackFilterBar slidePacks={slidePacks} />

      <SlidePackResults
        loading={loading}
        packs={packs}
        filtered={filtered}
        iconQuery={iconQuery}
        setIconQuery={setIconQuery}
        expandedId={expandedId}
        details={details}
        slidePackActions={slidePackActions}
      />
    </div>
  );
}
