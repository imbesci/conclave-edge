import type { Artifact, Skill } from "@/lib/api";
import { readDraft, onDraftSent } from "@/lib/rooms/drafts";
import { type Dispatch, type SetStateAction, type RefObject, useState, useEffect } from "react";
import type { SuggestKind } from "../composer-types";

type UseSuggestionsOptions = {
  files: Artifact[];
  draftKey: string;
  setDraft: Dispatch<SetStateAction<string>>;
  setStagedFiles: Dispatch<SetStateAction<File[]>>;
  setStagedArtifacts: Dispatch<SetStateAction<Artifact[]>>;
  draftKeyRef: RefObject<string>;
  setCheckAnswer: Dispatch<SetStateAction<boolean>>;
  askAgentRef: RefObject<boolean>;
  setAttachmentNotice: Dispatch<SetStateAction<string>>;
  setHiddenFrom: Dispatch<SetStateAction<{ principal_id: string; display_name: string }[]>>;
  prevFilesIdsRef: RefObject<Set<string>>;
  setActiveSkill: Dispatch<SetStateAction<Skill | null>>;
  setSkillValues: Dispatch<SetStateAction<Record<string, string>>>;
  setSkillNote: Dispatch<SetStateAction<string>>;
};
export function useSuggestions({
  files,
  draftKey,
  setDraft,
  setStagedFiles,
  setStagedArtifacts,
  draftKeyRef,
  setCheckAnswer,
  askAgentRef,
  setAttachmentNotice,
  setHiddenFrom,
  prevFilesIdsRef,
  setActiveSkill,
  setSkillValues,
  setSkillNote,
}: UseSuggestionsOptions) {
  const [suggest, setSuggest] = useState<{
    kind: SuggestKind;
    start: number;
    query: string;
  } | null>(null);
  useEffect(() => {
    if (draftKeyRef.current === draftKey) return;
    draftKeyRef.current = draftKey;
    const kept = readDraft(draftKey);
    setDraft(kept.text);
    setStagedFiles(kept.files);
    setStagedArtifacts(kept.artifacts);
    askAgentRef.current = false;
    setActiveSkill(null);
    setSkillValues({});
    setSkillNote("");
    setSuggest(null);
    setAttachmentNotice("");
    setHiddenFrom([]);
    prevFilesIdsRef.current = new Set();
    setCheckAnswer(false);
  }, [draftKey]);
  useEffect(
    () =>
      onDraftSent((key) => {
        if (key !== draftKeyRef.current) return;
        const left = readDraft(key);
        setDraft(left.text);
        setStagedFiles(left.files);
        setStagedArtifacts(left.artifacts);
      }),
    [],
  );
  useEffect(() => {
    const cur = new Set(files.map((f) => f.artifact_id));
    const prev = prevFilesIdsRef.current;
    if (prev.size > 0) {
      const removed = new Set([...prev].filter((id) => !cur.has(id)));
      if (removed.size > 0) {
        setStagedArtifacts((list) => list.filter((a) => !removed.has(a.artifact_id)));
      }
    }
    prevFilesIdsRef.current = cur;
  }, [files]);
  return { suggest, setSuggest };
}
