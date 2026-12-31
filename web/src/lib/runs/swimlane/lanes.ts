import type {
  SwimlaneTask,
  SwimlaneHandoff,
  SwimlaneAgent,
} from "@/components/affectui/swimlane/swimlane-types";
import type { Branch } from "@/lib/runs/swimlane/branches";
import { SAME, HANDOFF_STATUS, TONES, GLYPHS, LANE_STATUS } from "@/lib/runs/swimlane/swimlane-look";
import { isOpen } from "@/lib/runs/swimlane/waits";

type BuildLanesOptions = {
  rootTaskId: string;
  runStatus: "running" | "failed" | "done" | "cancelled";
  live: boolean;
  branches: Branch[];
  leadPills: SwimlaneTask[];
  handoffs: SwimlaneHandoff[];
};
export function buildLanes({
  rootTaskId,
  runStatus,
  live,
  branches,
  leadPills,
  handoffs,
}: BuildLanesOptions) {
  for (const b of branches) {
    const earlier = leadPills.filter((p) => p.start < b.spawn - SAME);
    const from = earlier[earlier.length - 1] ?? leadPills[0];
    if (from) {
      handoffs.push({
        id: `out:${b.laneId}`,
        fromTaskId: from.id,
        toTaskId: b.pills[0]!.id,
        sourceAnchor: "bottom",
        atTime: b.spawn,
        status: HANDOFF_STATUS[b.status],
      });
    }
    if (isOpen(b.status)) continue;
    const back = leadPills.filter((p) => p.start <= b.over + SAME);
    const to = back[back.length - 1];
    if (to && to.end > b.over + SAME) {
      handoffs.push({
        id: `in:${b.laneId}`,
        fromTaskId: b.pills[b.pills.length - 1]!.id,
        toTaskId: to.id,
        sourceAnchor: "end",
        targetAnchor: "edge",
        status: b.status === "failed" ? "error" : "done",
      });
    }
  }

  const lanes: SwimlaneAgent[] = [
    {
      id: rootTaskId,
      name: "Agent",
      tone: "blue",
      glyph: "plus",
      status: live ? "active" : runStatus === "done" ? "done" : "error",
    },
    ...branches.map((b, i): SwimlaneAgent => ({
      id: b.laneId,
      name: b.run.title,
      role: "Subtask",
      parentId: rootTaskId,
      tone: TONES[i % TONES.length],
      glyph: GLYPHS[i % GLYPHS.length],
      status: LANE_STATUS[b.status],
    })),
  ];
  return lanes;
}
