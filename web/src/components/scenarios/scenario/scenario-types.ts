import type { AppRoute } from "@/lib/navigation/route-types";
import type {
  SaveScenarioVersionPayload,
  ScenarioDetail,
  ScenarioSummary,
} from "@/lib/calculators/scenario-types";

export const INPUT_ROW_CLS =
  "sc-input-row flex flex-col gap-1.5 px-2 py-1 -mx-2 max-sm:mx-0 rounded-[9px] border border-transparent transition-[border-color,background-color]";
export type PendingSave = {
  scenarioId: string;
  payload: SaveScenarioVersionPayload;
  kind: "case" | "base" | "delete_case";
  caseName?: string;
};
export type ScenarioProblemProps = {
  scenarioId: string;
  navigate: (route: AppRoute, replace?: boolean) => void;
  errorKind: "none" | "error" | "access";
  errorMsg: string;
  loadScenario: (id: string) => Promise<void>;
};
export type ScenarioBreadcrumbProps = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  roomScenarios: ScenarioSummary[];
  detail: ScenarioDetail;
};
