import { useSessionBootstrap } from "./hooks/useSessionBootstrap";
import { useNavLayout } from "./hooks/useNavLayout";
import type { AppRoute } from "@/lib/navigation/route-types";
import type { Dispatch, RefObject, SetStateAction } from "react";

export const NAV_WIDTH_KEY = "conclave.navWidth";
export type ServerUnreachableProps = {
  setAuthChecked: Dispatch<SetStateAction<boolean>>;
  bootstrapSession: (isReauthAttempt?: boolean) => Promise<void>;
};
export type ShortcutsDialogProps = {
  sessionBootstrap: ReturnType<typeof useSessionBootstrap>;
};
export type UseNavHistoryOptions = {
  setRoute: Dispatch<SetStateAction<AppRoute>>;
  routeRef: RefObject<AppRoute>;
  navLayout: ReturnType<typeof useNavLayout>;
};
