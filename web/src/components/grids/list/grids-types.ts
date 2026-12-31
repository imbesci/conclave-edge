import type { GridQuestion } from "@/lib/grids/grid-types";

export const LIST_GRID =
  "grid grid-cols-[repeat(auto-fill,minmax(min(310px,100%),1fr))] max-[680px]:grid-cols-1 gap-3";
export type EditingSet = {
  setId: string | null;
  name: string;
  description: string;
  spaceId: string;
  questions: GridQuestion[];
};
