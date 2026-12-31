export type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";

export type ModelOption = {
  id: string;
  name: string;
  group: string;
  note?: string;
  reasoning: boolean;
  thinking_levels: ThinkingLevel[];
};

export type ModelsCatalog = {
  provider: "openrouter" | "bedrock" | "scripted";
  default_model: string;
  specialist_model: string;
  models: ModelOption[];
  unavailable?: string[];
  unpriced?: string[];
};

export type ThreadModelPref = {
  provider: "openrouter" | "bedrock" | "scripted";
  modelId: string | null;
  thinkingLevel: ThinkingLevel | null;
};
