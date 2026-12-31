import { ExternalLink, Loader2, Plus, Search, Shapes } from "lucide-react";
import { type Dispatch, type SetStateAction, useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { defaultSpaceId as pickDefaultSpace } from "@/lib/defaultSpace";
import type { FeatureViewProps } from "@/lib/features";
import { diagramsApi, type DiagramSummary, type DiagramTemplate } from "@/lib/diagrams";
import { dateTime } from "@/lib/utils";
import { Page } from "../ui/Page";
import { Badge, Button, Input } from "../ui/primitives";
import { DG_MODAL_BACKDROP, DG_MODAL_BOX } from "./DiagramCard";
import type { Space } from "@/lib/api";
import type { AppRoute } from "@/lib/router";

const DG_GRID_CLS = "grid grid-cols-[repeat(auto-fill,minmax(min(248px,100%),1fr))] gap-3";
const DG_CARD_CLS =
  "flex flex-col gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] px-3.5 py-[13px] text-left cursor-pointer transition-[border-color,background,box-shadow] duration-150 hover:border-[var(--brand-accent)] hover:shadow-[0_2px_10px_rgba(0,0,0,0.04)]";
const DG_META_CLS = "mt-auto flex flex-wrap items-center gap-2 text-[11.5px] text-[var(--muted-text)]";

type DiagramTemplatesSectionProps = {
  memberSpaces: Space[];
  defaultSpaceId: string;
  setDefaultSpaceId: Dispatch<SetStateAction<string>>;
  templates: DiagramTemplate[];
  loadingTemplates: boolean;
  spaceFilter: string;
  startingTemplate: string | null;
  quickStartTemplate: (templateId: string) => Promise<void>;
};

function DiagramTemplatesSection({
  memberSpaces,
  defaultSpaceId,
  setDefaultSpaceId,
  templates,
  loadingTemplates,
  spaceFilter,
  startingTemplate,
  quickStartTemplate,
}: DiagramTemplatesSectionProps) {
  return (
    <section className="page-sec" aria-label="Starter templates">
      <div className="page-sec-head">
        <h2 className="page-sec-title">Templates</h2>
        {memberSpaces.length > 0 && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              minWidth: 0,
              maxWidth: "100%",
              flexWrap: "wrap",
            }}
          >
            <label htmlFor="dg-default-room" className="lbl shrink-0">
              Create in
            </label>
            <select
              id="dg-default-room"
              aria-label="Room for new diagram"
              className="version-select"
              style={{ maxWidth: "min(220px, 100%)", minWidth: 0, height: 30, fontSize: 12.5 }}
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
        <div className="lbl flex items-center gap-1.5">
          <Loader2 size={13} className="animate-spin" />
          Loading templates…
        </div>
      ) : (
        <div className={DG_GRID_CLS}>
          {templates.map((tpl) => {
            const busy = startingTemplate === tpl.template_id;
            return (
              <button
                key={tpl.template_id}
                type="button"
                className={DG_CARD_CLS}
                disabled={busy || memberSpaces.length === 0}
                onClick={() => void quickStartTemplate(tpl.template_id)}
              >
                <div className="flex items-center justify-between gap-2">
                  <strong className="text-[13.5px]">{tpl.title}</strong>
                  <Badge variant="outline">{tpl.category}</Badge>
                </div>
                <div className="lbl text-[12.5px] leading-[1.45]">{tpl.description}</div>
                <div className={DG_META_CLS}>
                  {busy ? (
                    <>
                      <Loader2 size={12} className="animate-spin" />
                      <span>Creating…</span>
                    </>
                  ) : tpl.node_count > 0 ? (
                    <span>
                      {tpl.node_count} shapes · {tpl.edge_count} links
                    </span>
                  ) : (
                    <span>Empty whiteboard</span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

type SavedDiagramsSectionProps = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  memberSpaces: Space[];
  items: DiagramSummary[];
  loadingItems: boolean;
  query: string;
  setQuery: Dispatch<SetStateAction<string>>;
  spaceFilter: string;
  setSpaceFilter: Dispatch<SetStateAction<string>>;
  filtered: DiagramSummary[];
};

function SavedDiagramsSection({
  navigate,
  memberSpaces,
  items,
  loadingItems,
  query,
  setQuery,
  spaceFilter,
  setSpaceFilter,
  filtered,
}: SavedDiagramsSectionProps) {
  return (
    <section className="page-sec" aria-label="Room diagrams">
      <div className="page-sec-head">
        <h2 className="page-sec-title">Saved</h2>
        <div className="flex min-w-0 flex-[0_1_440px] items-center justify-end gap-2 max-sm:flex-[1_1_100%] max-sm:flex-wrap max-sm:justify-start">
          <div className="page-search max-sm:!flex-[1_1_180px]">
            <Search size={14} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search diagrams"
              aria-label="Search diagrams"
            />
          </div>
          <select
            aria-label="Filter by room"
            className="version-select flex-[0_1_200px] min-w-0 h-8 text-[12.5px] max-sm:!flex-[1_1_140px] max-sm:max-w-full"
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

      {loadingItems ? (
        <div className="lbl flex items-center gap-1.5 py-3">
          <Loader2 size={14} className="animate-spin" />
          Loading diagrams…
        </div>
      ) : filtered.length === 0 ? (
        <div className="page-empty">
          <h2>{items.length === 0 ? "No diagrams saved yet" : "No diagrams match your filter"}</h2>
          <p>
            {items.length === 0
              ? "Start from one of the templates above or ask an agent in any room to draw a diagram."
              : "Try clearing the search box or switching rooms."}
          </p>
        </div>
      ) : (
        <div className={DG_GRID_CLS}>
          {filtered.map((item) => (
            <button
              key={item.diagram_id}
              type="button"
              className={DG_CARD_CLS}
              onClick={() => navigate({ view: "diagram", diagramId: item.diagram_id })}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-[7px]">
                  <Shapes size={14} className="text-muted-foreground shrink-0" />
                  <strong className="text-[13.5px] [overflow-wrap:anywhere]">{item.title}</strong>
                </div>
                <Badge variant="outline" className="shrink-0">
                  v{item.version}
                </Badge>
              </div>
              {item.description && (
                <div className="lbl text-[12.5px] leading-[1.4]">
                  {item.description.length > 110 ? `${item.description.slice(0, 110)}…` : item.description}
                </div>
              )}
              <div className={DG_META_CLS}>
                <span>{item.space_name}</span>
                <span>·</span>
                <span>
                  {item.node_count} shape{item.node_count === 1 ? "" : "s"}
                </span>
                {item.edge_count > 0 && (
                  <>
                    <span>·</span>
                    <span>{item.edge_count} links</span>
                  </>
                )}
                <span>·</span>
                <span>{dateTime(item.created_at)}</span>
                <ExternalLink size={11} className="ml-auto opacity-60" />
              </div>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

type NewDiagramDialogProps = {
  memberSpaces: Space[];
  defaultSpaceId: string;
  newSpaceId: string;
  setNewSpaceId: Dispatch<SetStateAction<string>>;
  templates: DiagramTemplate[];
  setModalOpen: Dispatch<SetStateAction<boolean>>;
  newTitle: string;
  setNewTitle: Dispatch<SetStateAction<string>>;
  newTemplateId: string;
  setNewTemplateId: Dispatch<SetStateAction<string>>;
  creating: boolean;
  handleCreateCustom: (e: React.FormEvent) => Promise<void>;
};

function NewDiagramDialog({
  memberSpaces,
  defaultSpaceId,
  newSpaceId,
  setNewSpaceId,
  templates,
  setModalOpen,
  newTitle,
  setNewTitle,
  newTemplateId,
  setNewTemplateId,
  creating,
  handleCreateCustom,
}: NewDiagramDialogProps) {
  return (
    <div className={DG_MODAL_BACKDROP} onClick={() => !creating && setModalOpen(false)}>
      <form
        className={DG_MODAL_BOX}
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => void handleCreateCustom(e)}
      >
        <div className="flex items-center justify-between">
          <strong className="text-[15.5px]">New collaborative diagram</strong>
          <Button type="button" size="sm" variant="ghost" onClick={() => setModalOpen(false)}>
            Close
          </Button>
        </div>
        <label className="flex flex-col gap-[5px] text-[12.5px]">
          <span>Title</span>
          <Input
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="e.g. Q3 Deal Structure or Payment Architecture"
            autoFocus
          />
        </label>
        <label className="flex flex-col gap-[5px] text-[12.5px]">
          <span>Room</span>
          <select
            className="version-select"
            value={newSpaceId || defaultSpaceId}
            onChange={(e) => setNewSpaceId(e.target.value)}
          >
            {memberSpaces.map((sp) => (
              <option key={sp.space_id} value={sp.space_id}>
                {sp.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-[5px] text-[12.5px]">
          <span>Template</span>
          <select
            className="version-select"
            value={newTemplateId}
            onChange={(e) => setNewTemplateId(e.target.value)}
          >
            {templates.map((t) => (
              <option key={t.template_id} value={t.template_id}>
                {t.title} ({t.category})
              </option>
            ))}
          </select>
        </label>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => setModalOpen(false)} disabled={creating}>
            Cancel
          </Button>
          <Button type="submit" variant="accent" disabled={creating}>
            {creating ? "Creating…" : "Create diagram"}
          </Button>
        </div>
      </form>
    </div>
  );
}

export function DiagramsView({ spaces, navigate }: FeatureViewProps) {
  const memberSpaces = useMemo(() => spaces.filter((s) => s.member && !s.archived_at), [spaces]);
  const [defaultSpaceId, setDefaultSpaceId] = useState<string>(() => pickDefaultSpace(memberSpaces));
  const [newSpaceId, setNewSpaceId] = useState("");
  useEffect(() => {
    if (!defaultSpaceId && memberSpaces[0]) {
      setDefaultSpaceId(pickDefaultSpace(memberSpaces));
    }
    if (!newSpaceId && memberSpaces[0]) {
      setNewSpaceId(pickDefaultSpace(memberSpaces));
    }
  }, [defaultSpaceId, newSpaceId, memberSpaces]);
  const [items, setItems] = useState<DiagramSummary[]>([]);
  const [templates, setTemplates] = useState<DiagramTemplate[]>([]);
  const [loadingTemplates, setLoadingTemplates] = useState(true);
  const [loadingItems, setLoadingItems] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const loadAll = useCallback(() => {
    setLoadingTemplates(true);
    setLoadingItems(true);
    setError(null);
    void diagramsApi
      .templates()
      .then((tpls) => setTemplates(tpls))
      .catch((err) => setError((err as Error).message || "Could not load diagram templates."))
      .finally(() => setLoadingTemplates(false));
    void diagramsApi
      .listAll()
      .then((list) => setItems(list))
      .catch((err) => setError((err as Error).message || "Could not load diagrams."))
      .finally(() => setLoadingItems(false));
  }, []);
  useEffect(() => {
    loadAll();
  }, [loadAll]);
  const [query, setQuery] = useState("");
  const [spaceFilter, setSpaceFilter] = useState<string>("all");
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
  const [startingTemplate, setStartingTemplate] = useState<string | null>(null);
  const quickStartTemplate = async (templateId: string) => {
    const sid = spaceFilter !== "all" ? spaceFilter : defaultSpaceId || pickDefaultSpace(memberSpaces);
    if (!sid) {
      toast.error("Join or create a room first.");
      return;
    }
    setStartingTemplate(templateId);
    try {
      const created = await diagramsApi.create(sid, { template_id: templateId, post_message: true });
      toast.success(`Created "${created.title}"`);
      navigate({ view: "diagram", diagramId: created.diagram_id });
    } catch (err) {
      toast.error((err as Error).message || "Could not create diagram.");
    } finally {
      setStartingTemplate(null);
    }
  };
  const [modalOpen, setModalOpen] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newTemplateId, setNewTemplateId] = useState("blank");
  const [creating, setCreating] = useState(false);
  const handleCreateCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    const sid = newSpaceId || defaultSpaceId || pickDefaultSpace(memberSpaces);
    if (!sid) {
      toast.error("Select a room first.");
      return;
    }
    setCreating(true);
    try {
      const created = await diagramsApi.create(sid, {
        template_id: newTemplateId,
        ...(newTitle.trim() ? { title: newTitle.trim() } : {}),
        post_message: true,
      });
      setModalOpen(false);
      setNewTitle("");
      toast.success(`Created "${created.title}"`);
      navigate({ view: "diagram", diagramId: created.diagram_id });
    } catch (err) {
      toast.error((err as Error).message || "Could not create diagram.");
    } finally {
      setCreating(false);
    }
  };
  return (
    <Page
      title="Diagrams"
      description="Real-time collaborative Excalidraw whiteboards co-edited live by teammates and Conclave agents."
      testId="diagrams-directory"
      busy={loadingTemplates || loadingItems}
      actions={
        <Button variant="accent" onClick={() => setModalOpen(true)}>
          <Plus size={14} />
          New diagram
        </Button>
      }
    >
      {error && (
        <div className="alert-box" role="alert">
          {error}
        </div>
      )}

      <DiagramTemplatesSection
        memberSpaces={memberSpaces}
        defaultSpaceId={defaultSpaceId}
        setDefaultSpaceId={setDefaultSpaceId}
        templates={templates}
        loadingTemplates={loadingTemplates}
        spaceFilter={spaceFilter}
        startingTemplate={startingTemplate}
        quickStartTemplate={quickStartTemplate}
      />

      <SavedDiagramsSection
        navigate={navigate}
        memberSpaces={memberSpaces}
        items={items}
        loadingItems={loadingItems}
        query={query}
        setQuery={setQuery}
        spaceFilter={spaceFilter}
        setSpaceFilter={setSpaceFilter}
        filtered={filtered}
      />

      {modalOpen && (
        <NewDiagramDialog
          memberSpaces={memberSpaces}
          defaultSpaceId={defaultSpaceId}
          newSpaceId={newSpaceId}
          setNewSpaceId={setNewSpaceId}
          templates={templates}
          setModalOpen={setModalOpen}
          newTitle={newTitle}
          setNewTitle={setNewTitle}
          newTemplateId={newTemplateId}
          setNewTemplateId={setNewTemplateId}
          creating={creating}
          handleCreateCustom={handleCreateCustom}
        />
      )}
    </Page>
  );
}
