import type { Space, Person } from "@/lib/api";
import type { AppRoute } from "@/lib/navigation/route-types";
import type { RefObject } from "react";
import { useShellState } from "./hooks/useShellState";
import { useWorkspaceActions } from "./hooks/useWorkspaceActions";

export type AppScreensProps = {
  route: AppRoute;
  spaces: Space[];
  me: Person;
  spaceContext: { spaceId: string; me: string };
  lastSpaceIdRef: RefObject<string | null>;
  hasAdminRole: boolean;
  navigate: (next: AppRoute, replace?: boolean, opts?: { confirmed?: boolean }) => void;
  showArchived: boolean;
  refreshSpaces: (archived?: boolean, withPending?: boolean) => Promise<Space[] | null>;
  handleAuthExpired: () => void;
  handleSelectSpace: (sid: string) => void;
  handleOpenTask: (tid: string) => void;
  shellState: ReturnType<typeof useShellState>;
  signInCount: number;
  handleNotificationsChanged: () => void;
  workspaceActions: ReturnType<typeof useWorkspaceActions>;
};
