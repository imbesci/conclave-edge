import type { QuestionSet } from "@/lib/grids/grid-types";
import type { AppRoute } from "@/lib/navigation/route-types";
import type { Dispatch, SetStateAction } from "react";
import { useGridEdits } from "./hooks/useGridEdits";

export const COL_WIDTH = 196;
export const FIRST_COL_WIDTH = 250;
export type QuickFilter = "all" | "unchecked" | "flagged" | "unanswered" | "failed";
export type SortState = { key: "file" | string; dir: "asc" | "desc" } | null;
export const SOURCE_CHIP =
  "border-0 bg-transparent p-0 text-[11px] text-[var(--accent-ink)] cursor-pointer truncate max-w-[96px] hover:underline";
export type GridAccessLostProps = { navigate: (route: AppRoute, replace?: boolean) => void };
export type AddQuestionDialogProps = {
  addColOpen: boolean;
  setAddColOpen: Dispatch<SetStateAction<boolean>>;
  gridEdits: ReturnType<typeof useGridEdits>;
  questionSets: QuestionSet[];
};
