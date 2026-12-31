import { createContext, useContext } from "react";

import type { ItemRef } from "./model/model-types";
import type { CalculatorDraft } from "./draft/calculator-draft-types";

export type Builder = CalculatorDraft & {
  selected: ItemRef | null;
  select: (ref: ItemRef | null) => void;
  reveal: (ref: ItemRef) => void;
  inRoom: boolean;
};

export const BuilderContext = createContext<Builder | null>(null);

export function useBuilder(): Builder {
  const builder = useContext(BuilderContext);
  if (!builder) throw new Error("useBuilder must be used inside the calculator builder");
  return builder;
}
