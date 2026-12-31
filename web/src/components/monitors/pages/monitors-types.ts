import type { MonitorAction, MonitorDetail } from "@/lib/monitors/monitor-types";
import type { AppRoute } from "@/lib/navigation/route-types";
import type { Dispatch, SetStateAction } from "react";

export type MonitorUnavailableProps = { navigate: (route: AppRoute, replace?: boolean) => void };
export type MonitorNotFoundProps = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  error: string;
  load: (silent?: boolean) => Promise<void>;
};
export type MonitorStateBadgeProps = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  detail: MonitorDetail;
};
export type StoppedMonitorBannerProps = {
  detail: MonitorDetail;
  busyAction: string | null;
  runAction: (action: MonitorAction, successMsg: string) => Promise<void>;
  isCreator: boolean;
};
export type LastCheckFailedBannerProps = {
  detail: MonitorDetail;
  setEditOpen: Dispatch<SetStateAction<boolean>>;
};
export type MissingFiguresBannerProps = {
  detail: MonitorDetail;
  busyAction: string | null;
  runAction: (action: MonitorAction, successMsg: string) => Promise<void>;
  canTakeOver: boolean;
};
