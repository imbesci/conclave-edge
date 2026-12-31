import { AlertTriangle, Brain, Plus } from "lucide-react";
import { forwardRef, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

import { modeLabel } from "@/lib/agents/agent-modes";
import type { Artifact, ModelsCatalog, Skill, SpaceDetail, ThreadModelPref } from "@/lib/api";
import { readDraft, roomDraftKey, saveDraft } from "@/lib/rooms/drafts";
import { loadRoomAudience, previewAudience, saveRoomAudience } from "@/lib/review/audience";
import { type AudienceMode } from "@/lib/review/review-types";
import { useUserPreferences } from "@/lib/account/preferences";
import { useAnswerChecks, useFeature } from "@/lib/account/feature-flags";
import { cn } from "@/lib/utils";
import { useFileSources } from "../../sources/picker/useFileSources";
import { useRoomVerificationSetting } from "@/lib/verification/use-room-verification-setting";
import { NavigateContext } from "@/lib/navigation/navigate-context";
import { MemoryPreflightDrawer } from "../memory-preflight/MemoryPreflightDrawer";
import { ModelPickerPopover } from "../model-picker/ModelPickerPopover";
import { useIsCompactComposer } from "./hooks/useIsCompactComposer";
import type { AgentRole, SteerFallbackPayload, SpaceComposerHandle } from "./composer-types";
import { MODE_ICONS } from "./composer-constants";
import { useLeadingSkill } from "./hooks/useLeadingSkill";
import { useComposerKeyDown } from "./hooks/useComposerKeyDown";
import { useComposerPopovers } from "./hooks/useComposerPopovers";
import { SkillRunnerBar } from "./SkillRunnerBar";
import { SuggestionList } from "./SuggestionList";
import { AudienceBar } from "./AudienceBar";
import { StagedFilesStrip } from "./StagedFilesStrip";
import { AskAgentToggle } from "./AskAgentToggle";
import { ComposerFilePicker } from "./ComposerFilePicker";
import { AttachMenu } from "./AttachMenu";
import { RoleMenu } from "./RoleMenu";
import { ComposerRightControls } from "./ComposerRightControls";
import { useComposerDraft } from "./hooks/useComposerDraft";
import { useComposerSubmit } from "./hooks/useComposerSubmit";

type SpaceComposerProps = {
  me: string;
  roomId: string;
  space?: SpaceDetail;
  skills: Skill[];
  files: Artifact[];
  activeTaskId?: string | null;
  sending: boolean;
  uploading: boolean;
  modelsCatalog?: ModelsCatalog;
  modelPref: ThreadModelPref;
  onModelPrefChange: (next: ThreadModelPref) => void;
  onTypingChange?: (typing: boolean) => void;
  onSend: (payload: {
    text: string;
    to: AudienceMode;
    asAgent: boolean;
    role: AgentRole;
    files: File[];
    stagedArtifacts: Artifact[];
    existingArtifactIds: string[];
    checkAnswer?: boolean;
  }) => Promise<boolean>;
  onSteer: (
    text: string,
    mode: "steer" | "follow_up",
    fallback: SteerFallbackPayload,
  ) => Promise<boolean | "ended">;
  onCancelActive?: () => void;
  onFilesBrought?: () => void;
  onRunSkill: (payload: {
    skill: Skill;
    values: Record<string, string>;
    extraNote: string;
    files: File[];
    existingArtifactIds: string[];
  }) => Promise<boolean>;
};

export const SpaceComposer = forwardRef<SpaceComposerHandle, SpaceComposerProps>(function SpaceComposer(
  {
    me,
    roomId,
    space,
    skills,
    files,
    activeTaskId,
    sending,
    uploading,
    modelsCatalog,
    modelPref,
    onModelPrefChange,
    onTypingChange,
    onSend,
    onSteer,
    onCancelActive,
    onFilesBrought,
    onRunSkill,
  },
  ref,
) {
  const { preferences: userPrefs } = useUserPreferences();
  const enterToSend = userPrefs.enter_to_send;
  const canExternalSources = useFeature("external_file_sources");
  const canSandboxPython = useFeature("sandbox_python");
  const canSkills = useFeature("skills");
  const canMemory = useFeature("memory");
  const canVerification = useAnswerChecks();
  const canModelPicker = useFeature("model_picker");
  const isCompact = useIsCompactComposer();
  const { setting: verifySetting } = useRoomVerificationSetting(
    canVerification ? space?.space_id : undefined,
  );
  const autoVerifyOn = verifySetting?.effective === "on" || verifySetting?.effective === "required";
  const isPersonal = space?.kind === "personal";
  const memberCount = space?.people?.length ?? space?.members?.length ?? 1;
  const draftKey = roomDraftKey(me, roomId);
  const navigate = useContext(NavigateContext);
  const { sources, reload: reloadSources } = useFileSources();
  const [audience, setAudience] = useState<AudienceMode>(() =>
    loadRoomAudience(me, space?.space_id ?? "", space?.kind, memberCount),
  );
  const chooseAudience = useCallback(
    (next: AudienceMode) => {
      if (isPersonal) return;
      setAudience(next);
      if (space?.space_id) saveRoomAudience(me, space.space_id, next);
    },
    [isPersonal, me, space?.space_id],
  );
  const draftKeyRef = useRef(draftKey);
  const [draft, setDraft] = useState(() => readDraft(draftKey).text);
  const [stagedFiles, setStagedFiles] = useState<File[]>(() => readDraft(draftKey).files);
  const [stagedArtifacts, setStagedArtifacts] = useState<Artifact[]>(() => readDraft(draftKey).artifacts);
  useEffect(() => {
    saveDraft(draftKeyRef.current, { text: draft, files: stagedFiles, artifacts: stagedArtifacts });
  }, [draft, stagedFiles, stagedArtifacts]);
  const [skillNote, setSkillNote] = useState("");
  const [checkAnswer, setCheckAnswer] = useState(false);
  const askAgentRef = useRef(false);
  const [attachmentNotice, setAttachmentNotice] = useState("");
  const [hiddenFrom, setHiddenFrom] = useState<{ principal_id: string; display_name: string }[]>([]);
  const prevFilesIdsRef = useRef<Set<string>>(new Set());
  const [activeSkill, setActiveSkill] = useState<Skill | null>(null);
  const [skillValues, setSkillValues] = useState<Record<string, string>>({});
  const composerDraft = useComposerDraft({
    me,
    space,
    skills,
    files,
    onTypingChange,
    ref,
    canSkills,
    isCompact,
    isPersonal,
    memberCount,
    draftKey,
    audience,
    setAudience,
    chooseAudience,
    draftKeyRef,
    draft,
    setDraft,
    setStagedFiles,
    setStagedArtifacts,
    setSkillNote,
    setCheckAnswer,
    askAgentRef,
    setAttachmentNotice,
    hiddenFrom,
    setHiddenFrom,
    prevFilesIdsRef,
    activeSkill,
    setActiveSkill,
    setSkillValues,
  });
  const {
    suggest,
    setSuggest,
    textareaRef,
    signalTyping,
    stageFiles,
    stageArtifactForSandbox,
    role,
    skillFormRef,
    toolsOpen,
    setToolsOpen,
    setModeOpen,
    suggestionPicker,
  } = composerDraft;
  const { setSuggestIdx, detectSuggest, suggestItems } = suggestionPicker;
  const effectiveAudience = useMemo(
    () => previewAudience(draft, isPersonal ? "agent" : audience, role, space?.kind, space?.people ?? []),
    [draft, isPersonal, audience, role, space?.kind, space?.people],
  );
  const willAskAgent = effectiveAudience.to === "agent";
  const rawRole: AgentRole = effectiveAudience.role ?? role;
  const effectiveRole: AgentRole = rawRole === "analyst" && !canSandboxPython ? "lead" : rawRole;
  const matchLeadingSkill = useLeadingSkill({
    space,
    skills,
    files,
    canSkills,
    stagedArtifacts,
    setAttachmentNotice,
    setHiddenFrom,
    willAskAgent,
    effectiveRole,
  });
  const [steerMode, setSteerMode] = useState<"steer" | "follow_up">("steer");
  const { steering, submitMessage, runningSkill, submitActiveSkill } = useComposerSubmit({
    space,
    activeTaskId,
    sending,
    uploading,
    onSend,
    onSteer,
    onRunSkill,
    isPersonal,
    audience,
    draftKeyRef,
    draft,
    setDraft,
    stagedFiles,
    stagedArtifacts,
    skillNote,
    setSkillNote,
    checkAnswer,
    setCheckAnswer,
    activeSkill,
    setActiveSkill,
    skillValues,
    setSkillValues,
    composerDraft,
    willAskAgent,
    effectiveRole,
    matchLeadingSkill,
    steerMode,
  });
  const handleKeyDown = useComposerKeyDown({
    enterToSend,
    composerDraft,
    submitMessage,
  });
  const activeMode = modeLabel(effectiveRole);
  const ActiveModeIcon = MODE_ICONS[effectiveRole];
  const hasEnabledSkills = canSkills && skills.some((s) => s.enabled);
  const hasInput = Boolean(draft.trim() || stagedFiles.length > 0);
  const hasCompactMenuExtras =
    (canExternalSources && sources.length > 0) ||
    (willAskAgent && hasEnabledSkills) ||
    (willAskAgent && canVerification && !activeTaskId);
  useEffect(() => {
    if (!isCompact) {
      setToolsOpen(false);
      setModeOpen(false);
    }
  }, [isCompact]);
  const composerPopovers = useComposerPopovers({
    activeTaskId,
    isCompact,
    isPersonal,
    draft,
    setDraft,
    setSuggest,
    textareaRef,
    setToolsOpen,
    setModeOpen,
    setSuggestIdx,
    effectiveAudience,
    willAskAgent,
    steerMode,
    activeMode,
  });
  const { placeholder, audienceStatus } = composerPopovers;
  const [picking, setPicking] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [memoryPreflightOpen, setMemoryPreflightOpen] = useState(false);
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

        <div className={cn("composer-foot is-pill", isCompact && "is-compact")}>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            style={{ display: "none" }}
            onChange={(e) => {
              if (e.target.files?.length) stageFiles(e.target.files);
              e.target.value = "";
            }}
          />
          {canExternalSources && picking && space && (
            <ComposerFilePicker
              space={space}
              onFilesBrought={onFilesBrought}
              sources={sources}
              reloadSources={reloadSources}
              stageArtifactForSandbox={stageArtifactForSandbox}
              setPicking={setPicking}
            />
          )}

          <div className="composer-compact-left">
            {hasCompactMenuExtras ? (
              <AttachMenu
                activeTaskId={activeTaskId}
                sending={sending}
                uploading={uploading}
                canExternalSources={canExternalSources}
                canVerification={canVerification}
                autoVerifyOn={autoVerifyOn}
                sources={sources}
                checkAnswer={checkAnswer}
                setCheckAnswer={setCheckAnswer}
                toolsOpen={toolsOpen}
                setToolsOpen={setToolsOpen}
                willAskAgent={willAskAgent}
                hasEnabledSkills={hasEnabledSkills}
                composerPopovers={composerPopovers}
                setPicking={setPicking}
                fileInputRef={fileInputRef}
              />
            ) : (
              <button
                type="button"
                className="compact-plus-btn attach-btn"
                aria-label="Attach file"
                title="Attach file"
                onClick={() => fileInputRef.current?.click()}
              >
                <Plus size={16} />
              </button>
            )}

            {willAskAgent && !(isCompact && activeTaskId && hasInput) && (
              <RoleMenu
                canSandboxPython={canSandboxPython}
                isCompact={isCompact}
                composerDraft={composerDraft}
                effectiveRole={effectiveRole}
                activeMode={activeMode}
                ActiveModeIcon={ActiveModeIcon}
                composerPopovers={composerPopovers}
              />
            )}

            {willAskAgent && canModelPicker && !(isCompact && activeTaskId && hasInput) && (
              <ModelPickerPopover
                catalog={modelsCatalog}
                pref={modelPref}
                onChange={onModelPrefChange}
                compact
                returnFocusTo={textareaRef}
              />
            )}

            {willAskAgent && canMemory && space && !(isCompact && activeTaskId && hasInput) && (
              <button
                type="button"
                className="compact-mode-trigger"
                aria-label="Inspect eligible memories for this task"
                title="Inspect what memories this task could source (dry-run)"
                data-testid="composer-memory-preflight"
                onClick={() => setMemoryPreflightOpen(true)}
              >
                <Brain size={13} className="shrink-0" />
                {!isCompact && <span>Memories</span>}
              </button>
            )}
          </div>

          <ComposerRightControls
            space={space}
            activeTaskId={activeTaskId}
            sending={sending}
            uploading={uploading}
            onCancelActive={onCancelActive}
            canVerification={canVerification}
            isCompact={isCompact}
            autoVerifyOn={autoVerifyOn}
            checkAnswer={checkAnswer}
            setCheckAnswer={setCheckAnswer}
            willAskAgent={willAskAgent}
            steerMode={steerMode}
            setSteerMode={setSteerMode}
            steering={steering}
            hasInput={hasInput}
          />
        </div>
      </form>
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
});
