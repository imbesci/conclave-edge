import type { ModelsCatalog, ThinkingLevel, ThreadModelPref } from "./types/models";

export const THINKING_LABELS: Record<ThinkingLevel, string> = {
  off: "Off",
  minimal: "Minimal",
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra High",
  max: "Max",
};

export function formatModelShortName(modelId: string, catalog?: ModelsCatalog): string {
  const id = modelId.replace(/^amazon-bedrock\//, "");
  const found = catalog?.models.find((m) => m.id === modelId || m.id === id);
  if (found) return found.name;
  if (/(?:^|\/)arn:/.test(modelId)) return "Bedrock model";
  const slash = modelId.indexOf("/");
  const leaf = slash >= 0 ? modelId.slice(slash + 1) : modelId;
  return leaf.length > 32 ? `${leaf.slice(0, 31)}…` : leaf;
}

export function loadThreadModelPref(
  me: string,
  spaceId: string,
  provider: "openrouter" | "bedrock" | "scripted",
): ThreadModelPref {
  try {
    const raw = localStorage.getItem(`conclave.threadModel.${me}.${spaceId}`);
    if (raw) {
      const p = JSON.parse(raw) as Partial<ThreadModelPref>;
      if (p?.provider === provider) {
        return {
          provider,
          modelId: typeof p.modelId === "string" && p.modelId.trim() ? p.modelId.trim() : null,
          thinkingLevel:
            typeof p.thinkingLevel === "string" && p.thinkingLevel in THINKING_LABELS
              ? (p.thinkingLevel as ThinkingLevel)
              : null,
        };
      }
    }
  } catch {}
  return { provider, modelId: null, thinkingLevel: null };
}

export function saveThreadModelPref(me: string, spaceId: string, pref: ThreadModelPref): void {
  try {
    const key = `conclave.threadModel.${me}.${spaceId}`;
    if (!pref.modelId && !pref.thinkingLevel) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(pref));
  } catch {}
}
