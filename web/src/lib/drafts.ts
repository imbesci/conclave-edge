import type { Artifact } from "./api";

/**
 * What someone has typed but not sent, per person and place, for as long as the tab is open.
 * In memory only, and wiped at sign-out.
 */
export type Draft = { text: string; files: File[]; artifacts: Artifact[] };

const drafts = new Map<string, Draft>();

export const roomDraftKey = (me: string, spaceId: string) => `${me}\u0000room\u0000${spaceId}`;
export const threadDraftKey = (me: string, rootMessageId: string) => `${me}\u0000thread\u0000${rootMessageId}`;

export function readDraft(key: string): Draft {
  return drafts.get(key) ?? { text: "", files: [], artifacts: [] };
}

export function saveDraft(key: string, draft: Draft): void {
  if (draft.text || draft.files.length || draft.artifacts.length) drafts.set(key, draft);
  else drafts.delete(key);
}

const listeners = new Set<(key: string) => void>();

/** Told when something sent earlier is taken out of a draft, which can be long after the box moved on to another room. */
export function onDraftSent(listener: (key: string) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Take what was sent out of the draft it came from. Anything typed or added since stays. */
export function removeSent(key: string, sent: Draft): void {
  const now = readDraft(key);
  const attached = new Set(sent.artifacts.map((a) => a.artifact_id));
  saveDraft(key, {
    text: now.text === sent.text ? "" : now.text,
    files: now.files.filter((f) => !sent.files.includes(f)),
    artifacts: now.artifacts.filter((a) => !attached.has(a.artifact_id)),
  });
  for (const listener of listeners) listener(key);
}

export function clearDrafts(): void {
  drafts.clear();
}
