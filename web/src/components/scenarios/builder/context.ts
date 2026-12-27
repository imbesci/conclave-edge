import { createContext, useContext } from "react";

import type { ItemRef } from "./model";
import type { CalculatorDraft } from "./useCalculatorDraft";

/** What every part of the builder can reach: the calculator being edited and the row or box that is open. */
export type Builder = CalculatorDraft & {
  selected: ItemRef | null;
  select: (ref: ItemRef | null) => void;
  /** Open the worksheet or map at an item, from anywhere: an issue in the side panel, a chip in a formula. */
  reveal: (ref: ItemRef) => void;
  /** Whether this calculator belongs to a room, which has no library details or tests of its own. */
  inRoom: boolean;
};

export const BuilderContext = createContext<Builder | null>(null);

export function useBuilder(): Builder {
  const builder = useContext(BuilderContext);
  if (!builder) throw new Error("useBuilder must be used inside the calculator builder");
  return builder;
}
