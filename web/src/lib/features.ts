import { Bell, Calculator, Newspaper, Radar, Table2, Workflow, type LucideIcon } from "lucide-react";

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
  { route: { view: "digest" }, views: ["digest"], label: "Daily Digest", icon: Newspaper, ready: true },
  { route: { view: "workflows" }, views: ["workflows"], label: "Workflows", icon: Workflow, ready: true },
  { route: { view: "grids" }, views: ["grids", "grid"], label: "Data rooms", icon: Table2, ready: true },
  { route: { view: "monitors" }, views: ["monitors"], label: "Monitors", icon: Radar, ready: true },
  { route: { view: "notifications" }, views: ["notifications"], label: "Notifications", icon: Bell, ready: true },
  { route: { view: "scenarios" }, views: ["scenarios", "scenario"], label: "Calculators", icon: Calculator, ready: true },
];
