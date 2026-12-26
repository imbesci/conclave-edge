import { createContext, useContext } from "react";

import type { Artifact, Message } from "@/lib/api";
import type { CitationIndex } from "@/lib/citations";
import type { CitationTarget } from "../viewers/CitationDrawer";

export type ProofTab = "proof" | "sources";

export type OutdatedSourceNotice = {
  artifactId: string;
  name: string;
  citedVersion: number;
  latestVersion: number;
  latestArtifactId: string;
  uploadedAfterAnswer: boolean;
};

export type ProofTarget = {
  message: Message;
  tab: ProofTab;
  focusedClaim?: number | null;
  citation?: CitationTarget | null;
  citations?: CitationIndex;
  outdatedFiles?: OutdatedSourceNotice[];
  expandUncited?: boolean;
};

export type ProofActionsApi = {
  openProof: (target: ProofTarget) => void;
  closeProof: () => void;
  setProofTab: (tab: ProofTab) => void;
  selectProofClaim: (n: number | null) => void;
  selectProofCitation: (citation: CitationTarget | null) => void;
};

export type ProofInspectorApi = ProofActionsApi & {
  activeProof: ProofTarget | null;
};

const UNSET = Symbol("ProofContextUnset");

/** Stable actions context: identity does not change when selection/tab changes, preventing feed-wide re-renders. */
export const ProofActionsContext = createContext<ProofActionsApi | null | typeof UNSET>(UNSET);

/** Active drawer state context: consumed only by components that need live active-claim / active-message styling. */
export const ProofActiveContext = createContext<ProofTarget | null | typeof UNSET>(UNSET);

/** Combined context preserved for tests and thread-drawer null override (`<ProofInspectorContext value={null}>`). */
export const ProofInspectorContext = createContext<ProofInspectorApi | null | typeof UNSET>(UNSET);

export function useProofActions(): ProofActionsApi | null {
  const actions = useContext(ProofActionsContext);
  if (actions !== UNSET) return actions;
  const legacy = useContext(ProofInspectorContext);
  return legacy !== UNSET ? legacy : null;
}

export function useProofActive(): ProofTarget | null {
  const active = useContext(ProofActiveContext);
  if (active !== UNSET) return active;
  const legacy = useContext(ProofInspectorContext);
  return legacy !== UNSET ? (legacy?.activeProof ?? null) : null;
}

export function useProofInspector(): ProofInspectorApi | null {
  const actions = useContext(ProofActionsContext);
  const active = useContext(ProofActiveContext);
  const legacy = useContext(ProofInspectorContext);
  if (actions !== UNSET) {
    return actions ? { ...actions, activeProof: active !== UNSET ? active : null } : null;
  }
  if (legacy !== UNSET) return legacy;
  return null;
}

/**
 * Compute version drift for an answer: checks ONLY cited sources (never background reads),
 * skips series where the latest version is already cited in the same answer (e.g., v1-vs-v2 comparison),
 * and records whether the newer version was uploaded after the answer timestamp.
 */
export function computeOutdatedSources(
  citations: CitationIndex,
  files: Artifact[],
  messageCreatedAt?: string,
): OutdatedSourceNotice[] {
  if (files.length === 0 || citations.cited.length === 0) return [];
  const byId = new Map(files.map((f) => [f.artifact_id, f]));
  const latestBySeries = new Map<string, Artifact>();
  for (const f of files) {
    const key = f.series_id ?? f.artifact_id;
    const cur = latestBySeries.get(key);
    if (!cur || (f.version ?? 1) > (cur.version ?? 1)) latestBySeries.set(key, f);
  }
  const citedArtifactIds = new Set(
    citations.cited.map((g) => g.artifactId).filter((id): id is string => Boolean(id)),
  );
  const msgTime = messageCreatedAt ? Date.parse(messageCreatedAt) : NaN;
  const seen = new Set<string>();
  const out: OutdatedSourceNotice[] = [];
  for (const g of citations.cited) {
    if (!g.artifactId) continue;
    const citedArt = byId.get(g.artifactId);
    if (!citedArt) continue;
    const key = citedArt.series_id ?? citedArt.artifact_id;
    const latest = latestBySeries.get(key);
    if (
      latest &&
      latest.artifact_id !== citedArt.artifact_id &&
      !citedArtifactIds.has(latest.artifact_id) &&
      (latest.version ?? 1) > (citedArt.version ?? 1) &&
      !seen.has(key)
    ) {
      seen.add(key);
      const latestTime = latest.created_at ? Date.parse(latest.created_at) : NaN;
      const uploadedAfterAnswer =
        Number.isFinite(msgTime) && Number.isFinite(latestTime) ? latestTime > msgTime : true;
      out.push({
        artifactId: citedArt.artifact_id,
        name: latest.title || latest.name,
        citedVersion: citedArt.version ?? 1,
        latestVersion: latest.version ?? 1,
        latestArtifactId: latest.artifact_id,
        uploadedAfterAnswer,
      });
    }
  }
  return out;
}
