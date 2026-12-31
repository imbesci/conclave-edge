import { openWsStream } from "../http/web-socket";
import type { UnreadSummary } from "@/lib/notifications/notification-types";

export type MeLiveUpdate = {
  type?: "changed";
  what?: string[];
  unread?: UnreadSummary;
  features?: Record<string, boolean>;
  reconnected?: boolean;
  closedCode?: number;
  connected?: boolean;
};
export type MeLiveHandle = { close: () => void; reconnect: () => void };

export function liveMe(onUpdate: (u: MeLiveUpdate) => void): MeLiveHandle {
  const stream = openWsStream("/api/me/live", {
    retryMs: 1500,
    backoffFactor: 2,
    maxRetryMs: 15000,
    onOpen: (reconnected) => {
      onUpdate({ connected: true });
      if (reconnected) onUpdate({ reconnected: true });
    },
    onMessage: (u: MeLiveUpdate) => onUpdate(u),
    onClose: (code) => {
      onUpdate({ connected: false });
      if (code === 4401 || code === 4403 || code === 4404) {
        onUpdate({ closedCode: code });
        return true;
      }
    },
  });
  return { close: stream.close, reconnect: stream.reconnect };
}
