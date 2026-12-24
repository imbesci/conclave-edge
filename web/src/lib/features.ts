import { Bell, Calculator, Radar, Table2, type LucideIcon } from "lucide-react";

import type { Person, Space } from "./api";
import type { AppRoute } from "./router";

/** What App passes to every top-level feature page. */
export type FeatureViewProps = {
  me: Person;
  spaces: Space[];
  navigate: (route: AppRoute, replace?: boolean) => void;
};

/** Sidebar entries for feature pages. A feature sets `ready` when its page is finished. */
export const FEATURE_NAV: {
  route: AppRoute;
  views: AppRoute["view"][];
  label: string;
  icon: LucideIcon;
  ready: boolean;
}[] = [
  { route: { view: "grids" }, views: ["grids", "grid"], label: "Data rooms", icon: Table2, ready: false },
  { route: { view: "monitors" }, views: ["monitors"], label: "Monitors", icon: Radar, ready: false },
  { route: { view: "notifications" }, views: ["notifications"], label: "Notifications", icon: Bell, ready: false },
  { route: { view: "scenarios" }, views: ["scenarios", "scenario"], label: "Calculators", icon: Calculator, ready: true },
];
