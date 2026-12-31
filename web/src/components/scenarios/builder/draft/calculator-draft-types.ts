import type { Draft } from "../model/model-types";
import { useCalculatorDraft } from "./useCalculatorDraft";

export type BuilderMode = "new" | "personal" | "copy" | "room";
export type Details = {
  slug: string;
  category: string;
  tags: string;
  whenToUse: string;
  agentDiscoverable: boolean;
};
export type Work = Draft & { following: ReadonlySet<string> };
export type CalculatorDraft = ReturnType<typeof useCalculatorDraft>;
