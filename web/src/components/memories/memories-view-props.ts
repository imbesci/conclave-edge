import type { Person, Space } from "@/lib/api";
import type { AppRoute } from "@/lib/navigation/route-types";

export type MemoriesViewProps = {
  me: Person;
  spaces: Space[];
  initialTab?: string;
  focusMemoryId?: string;
  navigate: (route: AppRoute) => void;
};
