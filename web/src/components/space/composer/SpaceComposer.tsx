import type { SpaceComposerHandle } from "./composer-types";
import { AlertTriangle } from "lucide-react";
import { forwardRef } from "react";

import { cn } from "@/lib/utils";
import { MemoryPreflightDrawer } from "../memory-preflight/MemoryPreflightDrawer";
import { SkillRunnerBar } from "./SkillRunnerBar";
import { SuggestionList } from "./SuggestionList";
import { AudienceBar } from "./AudienceBar";
import { StagedFilesStrip } from "./StagedFilesStrip";
import { AskAgentToggle } from "./AskAgentToggle";
import type { SpaceComposerProps } from "./space-composer-props";
import { useComposerState } from "./hooks/useComposerState";
import { useComposerDrafting } from "./hooks/useComposerDrafting";
import { useComposerSending } from "./hooks/useComposerSending";
import { ComposerFoot } from "./ComposerFoot";

type ComposerFormProps = {
  props: SpaceComposerProps;
  composerState: ReturnType<typeof useComposerState>;
  composerDrafting: ReturnType<typeof useComposerDrafting>;
  detectSuggest: (value: string, cursor: number) => void;
  composerSending: ReturnType<typeof useComposerSending>;
};

function ComposerForm({
  props,
  composerState,
  composerDrafting,
  detectSuggest,
  composerSending,
}: ComposerFormProps) {
  const { space, activeTaskId } = props;
  const {
    isCompact,
    isPersonal,
    chooseAudience,
    draft,
    setDraft,
    stagedFiles,
    setStagedFiles,
    stagedArtifacts,
    setStagedArtifacts,
    attachmentNotice,
  } = composerState;
  const { willAskAgent, composerDraft } = composerDrafting;
  const { textareaRef, signalTyping } = composerDraft;
  const { handleKeyDown, composerSubmit, composerPopovers } = composerSending;
  const { steering, submitMessage } = composerSubmit;
  const { placeholder, audienceStatus } = composerPopovers;
  return (
    <form
      className={cn(
        "composer is-pill",
        isCompact && "is-compact",
        !isPersonal && "is-shared",
        !willAskAgent && "is-people-mode",
        activeTaskId && willAskAgent && "is-run-live",
      )}
      onSubmit={(e) => {
        e.preventDefault();
        void submitMessage();
      }}
    >
      {!isPersonal && space && (
        <AudienceBar
          chooseAudience={chooseAudience}
          willAskAgent={willAskAgent}
          audienceStatus={audienceStatus}
        />
      )}

      {(stagedFiles.length > 0 || stagedArtifacts.length > 0) && (
        <StagedFilesStrip
          stagedFiles={stagedFiles}
          setStagedFiles={setStagedFiles}
          stagedArtifacts={stagedArtifacts}
          setStagedArtifacts={setStagedArtifacts}
        />
      )}

      {attachmentNotice && (
        <div className="composer-attachment-notice" role="status" data-testid="composer-attachment-notice">
          <AlertTriangle size={13} className="shrink-0" />
          <span>{attachmentNotice}</span>
        </div>
      )}

      <AskAgentToggle
        draft={draft}
        setDraft={setDraft}
        textareaRef={textareaRef}
        signalTyping={signalTyping}
        detectSuggest={detectSuggest}
        willAskAgent={willAskAgent}
        handleKeyDown={handleKeyDown}
        placeholder={placeholder}
      />

      <ComposerFoot
        props={props}
        composerState={composerState}
        composerDrafting={composerDrafting}
        steering={steering}
        composerSending={composerSending}
      />
    </form>
  );
}

export const SpaceComposer = forwardRef<SpaceComposerHandle, SpaceComposerProps>(
  function SpaceComposer(props, ref) {
    const { me, roomId, space } = props;
    const composerState = useComposerState(me, roomId, space);
    const {
      canMemory,
      navigate,
      fileSources,
      draft,
      skillNote,
      setSkillNote,
      activeSkill,
      setActiveSkill,
      skillValues,
      setSkillValues,
    } = composerState;
    const { sources } = fileSources;
    const composerDrafting = useComposerDrafting(props, ref, composerState);
    const { composerDraft } = composerDrafting;
    const { suggest, skillFormRef, suggestionPicker } = composerDraft;
    const { setSuggestIdx, detectSuggest, suggestItems } = suggestionPicker;
    const composerSending = useComposerSending({
      props,
      composerState,
      sources,
      composerDrafting,
      setSuggestIdx,
    });
    const { composerSubmit, memoryPreflightOpen, setMemoryPreflightOpen } = composerSending;
    const { runningSkill, submitActiveSkill } = composerSubmit;
    return (
      <div className="composer-wrap" data-testid="conclave-composer">
        {activeSkill && (
          <SkillRunnerBar
            activeSkill={activeSkill}
            setActiveSkill={setActiveSkill}
            skillValues={skillValues}
            setSkillValues={setSkillValues}
            skillNote={skillNote}
            setSkillNote={setSkillNote}
            skillFormRef={skillFormRef}
            runningSkill={runningSkill}
            submitActiveSkill={submitActiveSkill}
          />
        )}

        {suggest && suggestItems.length > 0 && <SuggestionList suggestionPicker={suggestionPicker} />}

        <ComposerForm
          props={props}
          composerState={composerState}
          composerDrafting={composerDrafting}
          detectSuggest={detectSuggest}
          composerSending={composerSending}
        />
        {canMemory && memoryPreflightOpen && space && (
          <MemoryPreflightDrawer
            spaceId={space.space_id}
            prompt={draft}
            onClose={() => setMemoryPreflightOpen(false)}
            onManageMemories={(memoryId) => {
              setMemoryPreflightOpen(false);
              navigate?.({ view: "memories", ...(memoryId ? { memoryId } : {}) });
            }}
          />
        )}
      </div>
    );
  },
);
