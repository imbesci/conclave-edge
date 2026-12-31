import type { AppRoute } from "@/lib/navigation/route-types";

export type UnreadCallbacks = {
  onAuthExpired: () => void;
  onRoomsChanged: () => void;
  onPendingChanged: (() => void) | undefined;
  onFeaturesChanged: ((features?: Record<string, boolean>) => void) | undefined;
  navigate: (route: AppRoute, replace?: boolean) => void;
};
