import type { ConditionType, ScheduleEvery, ChangeSource } from "@/lib/monitors/monitor-types";

export type ConditionDraftRow = {
  key: string;
  type: ConditionType;
  subject: string;
  figure: string;
  limit: string;
  margin: string;
  by: string;
  relative: boolean;
  since: "last" | "baseline";
  direction: "either" | "up" | "down";
  value: string;
};
type FigureDraftRow = { key: string; name: string; note: string };

export type FormState = {
  name: string;
  subjects: string[];
  figures: FigureDraftRow[];
  conditions: ConditionDraftRow[];
  every: ScheduleEvery;
  time: string;
  day: number;
  timezone: string;
  onChanges: ChangeSource[];
  tell: "people" | "everyone";
  tellPeople: string[];
  postInRoom: boolean;
  dailyLimit: number;
  restartBaseline: boolean;
};
