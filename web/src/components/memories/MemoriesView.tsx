import { Plus } from "lucide-react";
import { useMemo, useState } from "react";

import { type Person, type Space } from "@/lib/api";
import { isTitleDerivedFromBody, memoryScopeMeta } from "@/lib/memories/memory-text";
import { type MemoryAuthority, type MemoryDetail, type MemoryKind } from "@/lib/memories/memory-types";
import type { AppRoute } from "@/lib/navigation/route-types";
import { Page } from "../ui/Page";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { type MemoriesTab, VALID_TABS } from "./memories-types";
import { useVisibleMemories } from "./hooks/useVisibleMemories";
import { useMemoryLibrary } from "./hooks/useMemoryLibrary";
import { useMemorySelection } from "./hooks/useMemorySelection";
import { useNewMemoryForm } from "./hooks/useNewMemoryForm";
import { useMemoryEdit } from "./hooks/useMemoryEdit";
import { useMemoryActions } from "./hooks/useMemoryActions";
import { usePublishRequests } from "./hooks/usePublishRequests";
import { MemoryTabs } from "./MemoryTabs";
import { MemoryFilters } from "./MemoryFilters";
import { NewMemoryForm } from "./NewMemoryForm";
import { ShareRequestsList } from "./ShareRequestsList";
import { PublishRequestsList } from "./PublishRequestsList";
import { MemoryList } from "./MemoryList";
import { MemoryDetailHeader } from "./MemoryDetailHeader";
import { MemoryEditForm } from "./MemoryEditForm";
import { MemoryDetailBody } from "./MemoryDetailBody";
import { ShareMemoryForm } from "./ShareMemoryForm";
import { PublishMemoryForm } from "./PublishMemoryForm";
import { MemoryHistory } from "./MemoryHistory";
import { MemoryTechnicalDetails } from "./MemoryTechnicalDetails";
import { useMemoryDetail } from "./hooks/useMemoryDetail";

type MemoriesViewProps = {
  me: Person;
  spaces: Space[];
  initialTab?: string;
  focusMemoryId?: string;
  navigate: (route: AppRoute) => void;
};

export function MemoriesView({ me, spaces, initialTab, focusMemoryId, navigate }: MemoriesViewProps) {
  const startTab: MemoriesTab =
    initialTab && VALID_TABS.has(initialTab as MemoriesTab) ? (initialTab as MemoriesTab) : "personal";
  const [query, setQuery] = useState("");
  const { memories, shares, requests, autoEnabled, loading, editAuthority, setEditAuthority, loadAll } =
    useMemoryLibrary(query);
  const [tab, setTab] = useState<MemoriesTab>(startTab);
  const { selectedId, setSelectedId, divisions, people } = useMemorySelection(
    initialTab,
    focusMemoryId,
    setTab,
  );
  const [publishOpen, setPublishOpen] = useState(false);
  const [detail, setDetail] = useState<MemoryDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editBody, setEditBody] = useState("");
  const [editKeywords, setEditKeywords] = useState("");
  const [editOptIn, setEditOptIn] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const loadDetail = useMemoryDetail({
    setEditAuthority,
    selectedId,
    setPublishOpen,
    setDetail,
    setDetailLoading,
    setEditing,
    setEditTitle,
    setEditBody,
    setEditKeywords,
    setEditOptIn,
    setShareOpen,
  });
  const visibleMemoriesState = useVisibleMemories(memories, requests, tab);
  const { visibleMemories } = visibleMemoriesState;
  const [newAuthority, setNewAuthority] = useState<MemoryAuthority>("directive");
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newBody, setNewBody] = useState("");
  const [newKind, setNewKind] = useState<MemoryKind>("preference");
  const newMemoryForm = useNewMemoryForm({
    loadAll,
    setSelectedId,
    setCreating,
    newTitle,
    setNewTitle,
    newBody,
    setNewBody,
    newKind,
    newAuthority,
  });
  const { promotingPersonal, handlePromoteSessionToPersonal } = newMemoryForm;
  const { savingEdit, handleSaveEdit } = useMemoryEdit({
    editAuthority,
    loadAll,
    detail,
    setEditing,
    editTitle,
    editBody,
    editKeywords,
    editOptIn,
    loadDetail,
  });
  const memoryActions = useMemoryActions({
    loadAll,
    selectedId,
    setSelectedId,
    detail,
    setShareOpen,
    loadDetail,
  });
  const { handleConfirmCandidate, handleDelete } = memoryActions;
  const [publishAuthority, setPublishAuthority] = useState<MemoryAuthority>("directive");
  const [publishKind, setPublishKind] = useState<
    "publish_division" | "publish_space" | "upgrade_room_directive"
  >("publish_division");
  const [publishTargetId, setPublishTargetId] = useState("");
  const publishRequests = usePublishRequests({
    loadAll,
    detail,
    setPublishOpen,
    loadDetail,
    publishKind,
    publishTargetId,
    publishAuthority,
  });
  const { handleRespondShare } = publishRequests;
  const nonPersonalSpaces = useMemo(() => spaces.filter((s) => s.kind !== "personal" && !s.closed), [spaces]);
  const detailDerived = detail ? isTitleDerivedFromBody(detail.title, detail.body) : false;
  const detailScope = detail ? memoryScopeMeta(detail.effective_scope || detail.scope) : null;
  return (
    <Page
      testId="conclave-memories-view"
      title="Memories"
      description="Inspect, edit, share, publish, or remove everything Conclave agents remember for you."
      actions={
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          {!autoEnabled && <Badge variant="warning">Autonomous capture paused</Badge>}
          <Button variant="accent" size="sm" onClick={() => setCreating((v) => !v)}>
            <Plus size={14} /> New personal memory
          </Button>
        </div>
      }
      tabs={
        <MemoryTabs
          navigate={navigate}
          shares={shares}
          tab={tab}
          setTab={setTab}
          visibleMemoriesState={visibleMemoriesState}
        />
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <MemoryFilters
          query={query}
          setQuery={setQuery}
          tab={tab}
          visibleMemoriesState={visibleMemoriesState}
        />

        {creating && (
          <NewMemoryForm
            newAuthority={newAuthority}
            setNewAuthority={setNewAuthority}
            setCreating={setCreating}
            newTitle={newTitle}
            setNewTitle={setNewTitle}
            newBody={newBody}
            setNewBody={setNewBody}
            newKind={newKind}
            setNewKind={setNewKind}
            newMemoryForm={newMemoryForm}
          />
        )}

        {tab === "shared" && (
          <ShareRequestsList shares={shares} loadAll={loadAll} handleRespondShare={handleRespondShare} />
        )}

        {tab === "requests" && (
          <PublishRequestsList
            me={me}
            requests={requests}
            loadAll={loadAll}
            publishRequests={publishRequests}
          />
        )}

        {tab !== "shared" && tab !== "requests" && (
          <div
            style={{
              display: "grid",
              gridTemplateColumns:
                detail || detailLoading ? "minmax(320px, 1fr) minmax(360px, 1.05fr)" : "1fr",
              gap: 16,
              alignItems: "start",
            }}
          >
            <MemoryList
              memories={memories}
              loading={loading}
              tab={tab}
              selectedId={selectedId}
              setSelectedId={setSelectedId}
              visibleMemories={visibleMemories}
              memoryActions={memoryActions}
            />

            {(detail || detailLoading) && (
              <div
                style={{
                  position: "sticky",
                  top: 16,
                  maxHeight: "calc(100vh - 110px)",
                  overflowY: "auto",
                  border: "1px solid var(--line)",
                  borderRadius: 12,
                  background: "var(--card)",
                  boxShadow: "var(--shadow-card)",
                  display: "flex",
                  flexDirection: "column",
                }}
              >
                {detailLoading && !detail ? (
                  <div style={{ padding: 18 }} className="lbl">
                    Loading details…
                  </div>
                ) : detail ? (
                  <>
                    <MemoryDetailHeader
                      setSelectedId={setSelectedId}
                      detail={detail}
                      editing={editing}
                      detailDerived={detailDerived}
                      detailScope={detailScope}
                    />

                    <div
                      style={{
                        padding: "16px 18px",
                        borderBottom: "1px solid var(--line)",
                        display: "flex",
                        flexDirection: "column",
                        gap: 14,
                      }}
                    >
                      {editing ? (
                        <MemoryEditForm
                          editAuthority={editAuthority}
                          setEditAuthority={setEditAuthority}
                          detail={detail}
                          setEditing={setEditing}
                          editTitle={editTitle}
                          setEditTitle={setEditTitle}
                          editBody={editBody}
                          setEditBody={setEditBody}
                          editKeywords={editKeywords}
                          setEditKeywords={setEditKeywords}
                          editOptIn={editOptIn}
                          setEditOptIn={setEditOptIn}
                          savingEdit={savingEdit}
                          handleSaveEdit={handleSaveEdit}
                        />
                      ) : (
                        <MemoryDetailBody
                          divisions={divisions}
                          detail={detail}
                          setEditing={setEditing}
                          setShareOpen={setShareOpen}
                          setPublishOpen={setPublishOpen}
                          promotingPersonal={promotingPersonal}
                          handlePromoteSessionToPersonal={handlePromoteSessionToPersonal}
                          handleConfirmCandidate={handleConfirmCandidate}
                          handleDelete={handleDelete}
                          setPublishKind={setPublishKind}
                          setPublishTargetId={setPublishTargetId}
                          nonPersonalSpaces={nonPersonalSpaces}
                          detailDerived={detailDerived}
                        />
                      )}

                      {shareOpen && (
                        <ShareMemoryForm
                          me={me}
                          people={people}
                          setShareOpen={setShareOpen}
                          memoryActions={memoryActions}
                        />
                      )}

                      {publishOpen && (
                        <PublishMemoryForm
                          divisions={divisions}
                          detail={detail}
                          setPublishOpen={setPublishOpen}
                          publishKind={publishKind}
                          setPublishKind={setPublishKind}
                          publishTargetId={publishTargetId}
                          setPublishTargetId={setPublishTargetId}
                          publishAuthority={publishAuthority}
                          setPublishAuthority={setPublishAuthority}
                          publishRequests={publishRequests}
                          nonPersonalSpaces={nonPersonalSpaces}
                        />
                      )}
                    </div>

                    <MemoryHistory detail={detail} />

                    {detail.versions.length > 1 && <MemoryTechnicalDetails detail={detail} />}
                  </>
                ) : null}
              </div>
            )}
          </div>
        )}
      </div>
    </Page>
  );
}
