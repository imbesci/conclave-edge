import { afterEach, vi } from "vitest";
import { type SwimlaneAgent, type SwimlaneHandoff, type SwimlaneTask } from "../swimlane-types";

export const DEMO_LANES: SwimlaneAgent[] = [
  { id: "lane-a", name: "Planner", tone: "blue", glyph: "plus" },
  { id: "lane-b", name: "Builder", tone: "purple", glyph: "bridge" },
  { id: "lane-c", name: "Reviewer", tone: "emerald", glyph: "funnel" },
];

export const DEMO_TASKS: SwimlaneTask[] = [
  { id: "plan", laneId: "lane-a", label: "Plan issue", start: 0, end: 5.5 },
  {
    id: "build",
    laneId: "lane-b",
    label: "Build pricing page",
    start: 7,
    end: 17.5,
    source: "github",
  },
  {
    id: "compare",
    laneId: "lane-c",
    label: "Compare design",
    start: 11.8,
    end: 20.6,
    source: "figma",
  },
  {
    id: "ship",
    laneId: "lane-a",
    label: "Ship preview",
    start: 22.2,
    end: 27.5,
    source: "vercel",
  },
];

export const DEMO_HANDOFFS: SwimlaneHandoff[] = [
  { id: "h1", fromTaskId: "plan", toTaskId: "build" },
  { id: "h2", fromTaskId: "build", toTaskId: "compare", sourceAnchor: "bottom", atTime: 11.1 },
  { id: "h3", fromTaskId: "build", toTaskId: "ship" },
  { id: "h4", fromTaskId: "compare", toTaskId: "ship" },
];

afterEach(() => {
  vi.useRealTimers();
});
