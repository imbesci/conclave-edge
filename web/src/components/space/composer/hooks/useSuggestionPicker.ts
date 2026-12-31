import type { SpaceDetail, Skill, Artifact, Person } from "@/lib/api";
import type { AudienceMode } from "@/lib/review/review-types";
import { type Dispatch, type SetStateAction, type RefObject, useState, useMemo } from "react";
import type { SuggestKind, SuggestItem } from "../composer-types";

type UseSuggestionPickerOptions = {
  me: string;
  space: SpaceDetail | undefined;
  skills: Skill[];
  files: Artifact[];
  canSkills: boolean;
  audience: AudienceMode;
  draft: string;
  setDraft: Dispatch<SetStateAction<string>>;
  hiddenFrom: { principal_id: string; display_name: string }[];
  suggest: { kind: SuggestKind; start: number; query: string } | null;
  setSuggest: Dispatch<SetStateAction<{ kind: SuggestKind; start: number; query: string } | null>>;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  stageArtifactForSandbox: (artifact: Artifact) => void;
  openSkillForm: (skill: Skill) => void;
};

type UseSuggestionDetectionOptions = {
  me: string;
  space: SpaceDetail | undefined;
  skills: Skill[];
  files: Artifact[];
  canSkills: boolean;
  audience: AudienceMode;
  hiddenFrom: { principal_id: string; display_name: string }[];
  suggest: { kind: SuggestKind; start: number; query: string } | null;
  setSuggest: Dispatch<SetStateAction<{ kind: SuggestKind; start: number; query: string } | null>>;
  setSuggestIdx: Dispatch<SetStateAction<number>>;
};

function useSuggestionDetection({
  me,
  space,
  skills,
  files,
  canSkills,
  audience,
  hiddenFrom,
  suggest,
  setSuggest,
  setSuggestIdx,
}: UseSuggestionDetectionOptions) {
  const detectSuggest = (value: string, cursor: number) => {
    const before = value.slice(0, cursor);
    const m = /(?:^|\s)([@/#])([a-zA-Z0-9._-]*)$/.exec(before);
    if (!m) {
      setSuggest(null);
      return;
    }
    const sigil = m[1]!;
    const query = (m[2] ?? "").toLowerCase();
    const start = cursor - query.length - 1;
    const kind: SuggestKind = sigil === "@" ? "mention" : sigil === "/" ? "skill" : "file";
    setSuggest({ kind, start, query });
    setSuggestIdx(0);
  };
  const hiddenIds = useMemo(() => new Set(hiddenFrom.map((p) => p.principal_id)), [hiddenFrom]);
  const suggestItems: SuggestItem[] = useMemo(() => {
    if (!suggest) return [];
    const q = suggest.query;
    if (suggest.kind === "mention") {
      const peopleItems: SuggestItem[] = (space?.people ?? [])
        .filter((p: Person) => p.principal_id !== me && !hiddenIds.has(p.principal_id))
        .map((p: Person) => ({
          kind: "mention" as const,
          key: `person:${p.principal_id}`,
          label: `@${p.principal_id}`,
          detail: p.display_name,
          insert: `@${p.principal_id} `,
        }));
      const roleItems: SuggestItem[] = [
        {
          kind: "mention" as const,
          key: "role:agent",
          label: "@agent",
          detail: "Ask the agent to answer",
          insert: "@agent ",
        },
      ];
      const ordered = audience === "people" ? [...peopleItems, ...roleItems] : [...roleItems, ...peopleItems];
      return ordered
        .filter((i) => !q || i.label.toLowerCase().includes(q) || i.detail.toLowerCase().includes(q))
        .slice(0, 8);
    }
    if (suggest.kind === "skill") {
      if (!canSkills) return [];
      return skills
        .filter((s) => s.enabled)
        .filter((s) => !q || s.slug.toLowerCase().includes(q) || s.name.toLowerCase().includes(q))
        .slice(0, 8)
        .map((s) => ({
          kind: "skill" as const,
          key: `skill:${s.skill_id}`,
          label: `/${s.slug}`,
          detail: s.name + (s.parameters.length ? ` (${s.parameters.length} inputs)` : ""),
          insert: `/${s.slug} `,
          skill: s,
        }));
    }
    return files
      .filter((f) => !q || f.name.toLowerCase().includes(q) || (f.title || "").toLowerCase().includes(q))
      .slice(0, 8)
      .map((f) => ({
        kind: "file" as const,
        key: `file:${f.artifact_id}`,
        label: f.title || f.name,
        detail: `${f.kind}${f.version ? ` v${f.version}` : ""}`,
        insert: "",
        artifact: f,
      }));
  }, [suggest, space?.people, me, hiddenIds, skills, files, audience, canSkills]);
  return { detectSuggest, suggestItems };
}

export function useSuggestionPicker({
  me,
  space,
  skills,
  files,
  canSkills,
  audience,
  draft,
  setDraft,
  hiddenFrom,
  suggest,
  setSuggest,
  textareaRef,
  stageArtifactForSandbox,
  openSkillForm,
}: UseSuggestionPickerOptions) {
  const [suggestIdx, setSuggestIdx] = useState(0);
  const { detectSuggest, suggestItems } = useSuggestionDetection({
    me,
    space,
    skills,
    files,
    canSkills,
    audience,
    hiddenFrom,
    suggest,
    setSuggest,
    setSuggestIdx,
  });
  const applySuggest = (item: SuggestItem) => {
    if (!suggest) return;
    const el = textareaRef.current;
    const cursor = el?.selectionStart ?? draft.length;
    const head = draft.slice(0, suggest.start);
    const tail = draft.slice(cursor);

    if (item.kind === "skill" && item.skill) {
      setSuggest(null);
      if (item.skill.parameters.length > 0) {
        openSkillForm(item.skill);
        setDraft((head + tail).trim());
        return;
      }
      const next = `${head}/${item.skill.slug} ${tail}`;
      setDraft(next);
      window.setTimeout(() => {
        el?.focus();
        const pos = head.length + item.skill!.slug.length + 2;
        el?.setSelectionRange(pos, pos);
      }, 0);
      return;
    }

    if (item.kind === "file" && item.artifact) {
      stageArtifactForSandbox(item.artifact);
      setDraft(`${head}${tail}`);
      setSuggest(null);
      window.setTimeout(() => el?.focus(), 0);
      return;
    }

    const next = `${head}${item.insert}${tail}`;
    setDraft(next);
    setSuggest(null);
    window.setTimeout(() => {
      el?.focus();
      const pos = head.length + item.insert.length;
      el?.setSelectionRange(pos, pos);
    }, 0);
  };
  return { suggestIdx, setSuggestIdx, detectSuggest, suggestItems, applySuggest };
}
