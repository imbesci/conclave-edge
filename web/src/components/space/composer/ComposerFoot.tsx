import type { FileSource } from "@/lib/files/file-sources";
import { cn } from "@/lib/utils";
import { Brain, Plus } from "lucide-react";
import { ModelPickerPopover } from "../model-picker/ModelPickerPopover";
import { AttachMenu } from "./AttachMenu";
import { ComposerFilePicker } from "./ComposerFilePicker";
import { ComposerRightControls } from "./ComposerRightControls";
import { useComposerDrafting } from "./hooks/useComposerDrafting";
import { useComposerSending } from "./hooks/useComposerSending";
import { useComposerState } from "./hooks/useComposerState";
import { RoleMenu } from "./RoleMenu";
import type { SpaceComposerProps } from "./space-composer-props";

type ComposerFootProps = {
  props: SpaceComposerProps;
  composerState: ReturnType<typeof useComposerState>;
  composerDrafting: ReturnType<typeof useComposerDrafting>;
  steering: boolean;
  composerSending: ReturnType<typeof useComposerSending>;
};
type ComposerCompactLeftProps = {
  props: ComposerFootProps["props"];
  composerState: ComposerFootProps["composerState"];
  composerDrafting: ComposerFootProps["composerDrafting"];
  composerSending: ComposerFootProps["composerSending"];
  sources: FileSource[];
};
type CompactAttachMenuProps = {
  props: ComposerCompactLeftProps["props"];
  composerState: ComposerCompactLeftProps["composerState"];
  composerSending: ComposerCompactLeftProps["composerSending"];
  sources: FileSource[];
  composerDraft: ComposerCompactLeftProps["composerDrafting"]["composerDraft"];
  willAskAgent: boolean;
};
function CompactAttachMenu({
  props,
  composerState,
  composerSending,
  sources,
  composerDraft,
  willAskAgent,
}: CompactAttachMenuProps) {
  const { activeTaskId, sending, uploading } = props;
  const { canExternalSources, canVerification, autoVerifyOn, checkAnswer, setCheckAnswer } = composerState;
  const { hasEnabledSkills, composerPopovers, setPicking, fileInputRef } = composerSending;
  const { toolsOpen, setToolsOpen } = composerDraft;
  return (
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
  );
}
function ComposerCompactLeft({
  props,
  composerState,
  composerDrafting,
  composerSending,
  sources,
}: ComposerCompactLeftProps) {
  const { space, activeTaskId, modelsCatalog, modelPref, onModelPrefChange } = props;
  const { canSandboxPython, canMemory, canModelPicker, isCompact } = composerState;
  const { composerDraft, willAskAgent, effectiveRole } = composerDrafting;
  const {
    activeMode,
    ActiveModeIcon,
    hasInput,
    hasCompactMenuExtras,
    composerPopovers,
    fileInputRef,
    setMemoryPreflightOpen,
  } = composerSending;
  const { textareaRef } = composerDraft;
  return (
    <div className="composer-compact-left">
      {hasCompactMenuExtras ? (
        <CompactAttachMenu
          props={props}
          composerState={composerState}
          composerSending={composerSending}
          sources={sources}
          composerDraft={composerDraft}
          willAskAgent={willAskAgent}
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
  );
}
type ComposerActionsProps = {
  props: ComposerFootProps["props"];
  composerState: ComposerFootProps["composerState"];
  composerDrafting: ComposerFootProps["composerDrafting"];
  steering: boolean;
  hasInput: boolean;
};
function ComposerActions({
  props,
  composerState,
  composerDrafting,
  steering,
  hasInput,
}: ComposerActionsProps) {
  const { space, activeTaskId, sending, uploading, onCancelActive } = props;
  const { canVerification, isCompact, autoVerifyOn, checkAnswer, setCheckAnswer } = composerState;
  const { willAskAgent, steerMode, setSteerMode } = composerDrafting;
  return (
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
  );
}
export function ComposerFoot({
  props,
  composerState,
  composerDrafting,
  steering,
  composerSending,
}: ComposerFootProps) {
  const { canExternalSources, isCompact, fileSources } = composerState;
  const { composerDraft } = composerDrafting;
  const { hasInput, picking, setPicking, fileInputRef } = composerSending;
  const { space, onFilesBrought } = props;
  const { sources, reload: reloadSources } = fileSources;
  const { stageFiles, stageArtifactForSandbox } = composerDraft;
  return (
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

      <ComposerCompactLeft
        props={props}
        composerState={composerState}
        composerDrafting={composerDrafting}
        composerSending={composerSending}
        sources={sources}
      />

      <ComposerActions
        props={props}
        composerState={composerState}
        composerDrafting={composerDrafting}
        steering={steering}
        hasInput={hasInput}
      />
    </div>
  );
}
