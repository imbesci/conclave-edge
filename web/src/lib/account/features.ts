import {
  AppWindow,
  Bell,
  Brain,
  Calculator,
  House,
  Newspaper,
  Radar,
  Shapes,
  Table2,
  Workflow,
  type LucideIcon,
} from "lucide-react";

import type { Person, Space } from "../api";
import type { AppRoute } from "../navigation/route-types";

export type FeatureViewProps = {
  me: Person;
  spaces: Space[];
  navigate: (route: AppRoute, replace?: boolean) => void;
};

export const FEATURE_NAV: {
  route: AppRoute;
  views: AppRoute["view"][];
  label: string;
  icon: LucideIcon;
  ready: boolean;
  flag?: string;
}[] = [
  { route: { view: "board" }, views: ["board"], label: "Home", icon: House, ready: true, flag: "board" },
  {
    route: { view: "memories" },
    views: ["memories"],
    label: "Memories",
    icon: Brain,
    ready: true,
    flag: "memory",
  },
  {
    route: { view: "digest" },
    views: ["digest"],
    label: "Digest",
    icon: Newspaper,
    ready: true,
    flag: "digest",
  },
  {
    route: { view: "workflows" },
    views: ["workflows"],
    label: "Workflows",
    icon: Workflow,
    ready: true,
    flag: "workflows",
  },
  {
    route: { view: "grids" },
    views: ["grids", "grid"],
    label: "Data rooms",
    icon: Table2,
    ready: true,
    flag: "data_rooms",
  },
  {
    route: { view: "monitors" },
    views: ["monitors"],
    label: "Monitors",
    icon: Radar,
    ready: true,
    flag: "monitors",
  },
  {
    route: { view: "notifications" },
    views: ["notifications"],
    label: "Notifications",
    icon: Bell,
    ready: true,
  },
  {
    route: { view: "scenarios" },
    views: ["scenarios", "scenario"],
    label: "Calculators",
    icon: Calculator,
    ready: true,
    flag: "calculators",
  },
  {
    route: { view: "diagrams" },
    views: ["diagrams", "diagram"],
    label: "Diagrams",
    icon: Shapes,
    ready: true,
    flag: "diagrams",
  },
  {
    route: { view: "pages" },
    views: ["pages", "page"],
    label: "Pages",
    icon: AppWindow,
    ready: true,
    flag: "pages",
  },
];
