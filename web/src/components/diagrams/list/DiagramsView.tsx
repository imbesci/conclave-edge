import { Plus } from "lucide-react";
import { type Dispatch, type SetStateAction, useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { defaultSpaceId as pickDefaultSpace } from "@/lib/rooms/default-space";
import type { FeatureViewProps } from "@/lib/account/features";
import { diagramsApi } from "@/lib/diagrams/diagrams-api";
import { type DiagramSummary, type DiagramTemplate } from "@/lib/diagrams/diagram-types";
import { Page } from "../../ui/Page";
import { Button } from "@/components/ui/Button";
import { DiagramTemplatesSection } from "./DiagramTemplatesSection";
import { SavedDiagramsSection } from "./SavedDiagramsSection";
import { NewDiagramDialog } from "./NewDiagramDialog";
import type { AppRoute } from "@/lib/navigation/route-types";
import type { Space } from "@/lib/api";

type UseDiagramListsOptions = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  memberSpaces: Space[];
  defaultSpaceId: string;
  items: DiagramSummary[];
  setItems: Dispatch<SetStateAction<DiagramSummary[]>>;
  setTemplates: Dispatch<SetStateAction<DiagramTemplate[]>>;
};

function useDiagramLists({
  navigate,
  memberSpaces,
  defaultSpaceId,
  items,
  setItems,
  setTemplates,
}: UseDiagramListsOptions) {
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
  return {
    loadingTemplates,
    loadingItems,
    error,
    query,
    setQuery,
    spaceFilter,
    setSpaceFilter,
    filtered,
    startingTemplate,
    quickStartTemplate,
  };
}

type UseDiagramCreationOptions = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  memberSpaces: Space[];
  defaultSpaceId: string;
  newSpaceId: string;
  setModalOpen: Dispatch<SetStateAction<boolean>>;
  newTitle: string;
  setNewTitle: Dispatch<SetStateAction<string>>;
  newTemplateId: string;
};

function useDiagramCreation({
  navigate,
  memberSpaces,
  defaultSpaceId,
  newSpaceId,
  setModalOpen,
  newTitle,
  setNewTitle,
  newTemplateId,
}: UseDiagramCreationOptions) {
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
  return { creating, handleCreateCustom };
}

type UseDiagramListOptions = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  memberSpaces: Space[];
  defaultSpaceId: string;
  setDefaultSpaceId: Dispatch<SetStateAction<string>>;
  newSpaceId: string;
  setNewSpaceId: Dispatch<SetStateAction<string>>;
};

function useDiagramList({
  navigate,
  memberSpaces,
  defaultSpaceId,
  setDefaultSpaceId,
  newSpaceId,
  setNewSpaceId,
}: UseDiagramListOptions) {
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
  const diagramLists = useDiagramLists({
    navigate,
    memberSpaces,
    defaultSpaceId,
    items,
    setItems,
    setTemplates,
  });
  return { items, templates, diagramLists };
}

export function DiagramsView({ spaces, navigate }: FeatureViewProps) {
  const memberSpaces = useMemo(() => spaces.filter((s) => s.member && !s.archived_at), [spaces]);
  const [defaultSpaceId, setDefaultSpaceId] = useState<string>(() => pickDefaultSpace(memberSpaces));
  const [newSpaceId, setNewSpaceId] = useState("");
  const { items, templates, diagramLists } = useDiagramList({
    navigate,
    memberSpaces,
    defaultSpaceId,
    setDefaultSpaceId,
    newSpaceId,
    setNewSpaceId,
  });
  const {
    loadingTemplates,
    loadingItems,
    error,
    query,
    setQuery,
    spaceFilter,
    setSpaceFilter,
    filtered,
    startingTemplate,
    quickStartTemplate,
  } = diagramLists;
  const [modalOpen, setModalOpen] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newTemplateId, setNewTemplateId] = useState("blank");
  const { creating, handleCreateCustom } = useDiagramCreation({
    navigate,
    memberSpaces,
    defaultSpaceId,
    newSpaceId,
    setModalOpen,
    newTitle,
    setNewTitle,
    newTemplateId,
  });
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
