import { useFileSources } from "@/components/sources/picker/useFileSources";
import { useFeature, useAnswerChecks } from "@/lib/account/feature-flags";
import { useUserPreferences } from "@/lib/account/preferences";
import type { SpaceDetail, Artifact, Skill } from "@/lib/api";
import { NavigateContext } from "@/lib/navigation/navigate-context";
import { loadRoomAudience, saveRoomAudience } from "@/lib/review/audience";
import type { AudienceMode } from "@/lib/review/review-types";
import { roomDraftKey, readDraft, saveDraft } from "@/lib/rooms/drafts";
import { useRoomVerificationSetting } from "@/lib/verification/use-room-verification-setting";
import { useContext, useState, useCallback, useRef, useEffect } from "react";
import { useIsCompactComposer } from "./useIsCompactComposer";

export function useComposerState(me: string, roomId: string, space: SpaceDetail | undefined) {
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
  const fileSources = useFileSources();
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
  return {
    enterToSend,
    canExternalSources,
    canSandboxPython,
    canSkills,
    canMemory,
    canVerification,
    canModelPicker,
    isCompact,
    autoVerifyOn,
    isPersonal,
    memberCount,
    draftKey,
    navigate,
    fileSources,
    audience,
    setAudience,
    chooseAudience,
    draftKeyRef,
    draft,
    setDraft,
    stagedFiles,
    setStagedFiles,
    stagedArtifacts,
    setStagedArtifacts,
    skillNote,
    setSkillNote,
    checkAnswer,
    setCheckAnswer,
    askAgentRef,
    attachmentNotice,
    setAttachmentNotice,
    hiddenFrom,
    setHiddenFrom,
    prevFilesIdsRef,
    activeSkill,
    setActiveSkill,
    skillValues,
    setSkillValues,
  };
}
