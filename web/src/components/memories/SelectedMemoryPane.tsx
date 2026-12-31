import type { Person } from "@/lib/api";
import type { MemoryDetail } from "@/lib/memories/memory-types";
import type { Dispatch, SetStateAction } from "react";
import { useMemoriesState } from "./hooks/useMemoriesState";
import { useMemoryCommands } from "./hooks/useMemoryCommands";
import { MemoryDetailBody } from "./MemoryDetailBody";
import { MemoryDetailHeader } from "./MemoryDetailHeader";
import { MemoryEditForm } from "./MemoryEditForm";
import { MemoryHistory } from "./MemoryHistory";
import { MemoryTechnicalDetails } from "./MemoryTechnicalDetails";
import { PublishMemoryForm } from "./PublishMemoryForm";
import { ShareMemoryForm } from "./ShareMemoryForm";

type SelectedMemoryPaneProps = {
  me: Person;
  memoriesState: ReturnType<typeof useMemoriesState>;
  memoryCommands: ReturnType<typeof useMemoryCommands>;
};
type MemoryReadingProps = {
  me: Person;
  memoriesState: SelectedMemoryPaneProps["memoriesState"];
  memoryCommands: SelectedMemoryPaneProps["memoryCommands"];
  detail: MemoryDetail;
};
type EditSectionProps = {
  memoriesState: MemoryReadingProps["memoriesState"];
  detail: MemoryDetail;
  memoryEdit: MemoryReadingProps["memoryCommands"]["memoryEdit"];
};
function EditSection({ memoriesState, detail, memoryEdit }: EditSectionProps) {
  const {
    setEditing,
    editTitle,
    setEditTitle,
    editBody,
    setEditBody,
    editKeywords,
    setEditKeywords,
    editOptIn,
    setEditOptIn,
    memoryLibrary,
  } = memoriesState;
  const { editAuthority, setEditAuthority } = memoryLibrary;
  const { savingEdit, handleSaveEdit } = memoryEdit;
  return (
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
  );
}
type PublishSectionProps = {
  memoryCommands: MemoryReadingProps["memoryCommands"];
  detail: MemoryDetail;
  setPublishOpen: Dispatch<SetStateAction<boolean>>;
  divisions: { division_id: string; display_name: string }[];
};
function PublishSection({ memoryCommands, detail, setPublishOpen, divisions }: PublishSectionProps) {
  const {
    publishAuthority,
    setPublishAuthority,
    publishKind,
    setPublishKind,
    publishTargetId,
    setPublishTargetId,
    publishRequests,
    nonPersonalSpaces,
  } = memoryCommands;
  return (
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
  );
}
function MemoryReading({ me, memoriesState, memoryCommands, detail }: MemoryReadingProps) {
  const { publishOpen, setPublishOpen, editing, setEditing, shareOpen, setShareOpen, memorySelection } =
    memoriesState;
  const {
    memoryActions,
    setPublishKind,
    setPublishTargetId,
    nonPersonalSpaces,
    detailDerived,
    detailScope,
    newMemoryForm,
    memoryEdit,
  } = memoryCommands;
  const { setSelectedId, divisions, people } = memorySelection;
  const { promotingPersonal, handlePromoteSessionToPersonal } = newMemoryForm;
  const { handleConfirmCandidate, handleDelete } = memoryActions;
  return (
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
          <EditSection memoriesState={memoriesState} detail={detail} memoryEdit={memoryEdit} />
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
          <PublishSection
            memoryCommands={memoryCommands}
            detail={detail}
            setPublishOpen={setPublishOpen}
            divisions={divisions}
          />
        )}
      </div>

      <MemoryHistory detail={detail} />

      {detail.versions.length > 1 && <MemoryTechnicalDetails detail={detail} />}
    </>
  );
}
export function SelectedMemoryPane({ me, memoriesState, memoryCommands }: SelectedMemoryPaneProps) {
  const { detail, detailLoading } = memoriesState;
  return (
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
        <MemoryReading
          me={me}
          memoriesState={memoriesState}
          memoryCommands={memoryCommands}
          detail={detail}
        />
      ) : null}
    </div>
  );
}
