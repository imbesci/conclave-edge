import type { Message, Person, Artifact } from "@/lib/api";
import { reviewApi } from "@/lib/review/review-api";
import { type ReviewRole, type AudienceMode } from "@/lib/review/review-types";
import { type Dispatch, type SetStateAction, useMemo, useEffect, useState } from "react";

type UseThreadMentionsOptions = {
  spaceId: string;
  me: string;
  spaceKind: "personal" | "private" | "division" | undefined;
  spaceEpoch: number | undefined;
  rootMessage: Message;
  people: Person[];
  files: Artifact[];
  hiddenFrom: { principal_id: string; display_name: string }[];
  setHiddenFrom: Dispatch<SetStateAction<{ principal_id: string; display_name: string }[]>>;
  setThreadNotice: Dispatch<SetStateAction<string>>;
  role: ReviewRole;
  effectiveAudience: {
    to: AudienceMode;
    role: ReviewRole | null;
    triggeredByMention: boolean;
    mentions: string[];
  };
};
export function useThreadMentions({
  spaceId,
  me,
  spaceKind,
  spaceEpoch,
  rootMessage,
  people,
  files,
  hiddenFrom,
  setHiddenFrom,
  setThreadNotice,
  role,
  effectiveAudience,
}: UseThreadMentionsOptions) {
  const willAskAgent = effectiveAudience.to === "agent";
  const effectiveRole: ReviewRole = effectiveAudience.role ?? role;
  const peopleKey = useMemo(
    () => people.map((p) => `${p.principal_id}:${p.display_name}`).join(","),
    [people],
  );
  const filesKey = useMemo(() => files.map((f) => f.artifact_id).join(","), [files]);
  useEffect(() => {
    if (!spaceId || spaceKind === "personal" || !rootMessage.message_id) {
      setHiddenFrom([]);
      setThreadNotice("");
      return;
    }
    let cancelled = false;
    void reviewApi
      .address(spaceId, {
        text: "",
        to: willAskAgent ? "agent" : "people",
        role: willAskAgent ? effectiveRole : null,
        thread_root_id: rootMessage.message_id,
      })
      .then((res) => {
        if (cancelled) return;
        setHiddenFrom(res.hidden_from ?? []);
        setThreadNotice(res.attachment_notice || "");
      })
      .catch(() => {
        if (cancelled) return;
        setHiddenFrom([]);
        setThreadNotice("");
      });
    return () => {
      cancelled = true;
    };
  }, [
    spaceId,
    spaceKind,
    spaceEpoch,
    peopleKey,
    filesKey,
    rootMessage.message_id,
    willAskAgent,
    effectiveRole,
  ]);
  const hiddenIds = useMemo(() => new Set(hiddenFrom.map((p) => p.principal_id)), [hiddenFrom]);
  const [mention, setMention] = useState<{ start: number; query: string } | null>(null);
  const mentionCandidates = useMemo(() => {
    if (!mention) return [];
    const q = mention.query.toLowerCase();
    const items = [
      ...people
        .filter((p) => p.principal_id !== me && !hiddenIds.has(p.principal_id))
        .map((p) => ({ key: p.principal_id, label: `@${p.principal_id}`, detail: p.display_name })),
      { key: "agent", label: "@agent", detail: "Ask the agent to answer" },
    ];
    return items
      .filter((i) => !q || i.label.toLowerCase().includes(q) || i.detail.toLowerCase().includes(q))
      .slice(0, 6);
  }, [mention, people, me, hiddenIds]);
  const [mentionIdx, setMentionIdx] = useState(0);
  const detectMention = (val: string, cursor: number) => {
    const before = val.slice(0, cursor);
    const m = /(?:^|\s)@([a-zA-Z0-9._-]*)$/.exec(before);
    if (!m) {
      setMention(null);
      return;
    }
    setMention({ start: cursor - (m[1]?.length ?? 0) - 1, query: m[1] ?? "" });
    setMentionIdx(0);
  };
  return { willAskAgent, mention, setMention, mentionCandidates, mentionIdx, setMentionIdx, detectMention };
}
