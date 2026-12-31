import { openWsStream } from "../http/web-socket";
import { invalidateSpaceCache } from "./cache/spaces";
import type { Approval } from "./types/approvals";
import type { Artifact } from "./types/artifacts";
import type { Message } from "./types/messages";
import type { PresenceViewer, RoomMemory } from "./types/spaces";
import type { StreamEvent } from "./types/streams";

export type LiveUpdate = {
  messages?: Message[];
  approvals?: Approval[];
  files?: Artifact[];
  memories?: RoomMemory[];
  presence?: PresenceViewer[];
  typing?: PresenceViewer[];
  stream?: StreamEvent;
  event?: string;
  space_event?: { kind: string; epoch?: number };
  reconnected?: boolean;
  closedCode?: number;
};

export type LiveHandle = {
  close: () => void;
  reconnect: () => void;
  sendTyping: (typing: boolean, threadRootId?: string | null) => void;
  isConnected?: () => boolean;
};

export function live(spaceId: string, onUpdate: (u: LiveUpdate) => void): LiveHandle {
  const stream = openWsStream(`/api/spaces/${spaceId}/live`, {
    pingOnResume: true,
    onOpen: (reconnected) => {
      if (reconnected) onUpdate({ reconnected: true });
    },
    onMessage: (u) => onUpdate(u),
    onClose: (code) => {
      if (code === 4401 || code === 4403 || code === 4404) {
        if (code !== 4401) invalidateSpaceCache(spaceId);
        onUpdate({ closedCode: code });
        return true;
      }
    },
  });
  return {
    close: stream.close,
    reconnect: stream.reconnect,
    isConnected: stream.isConnected,
    sendTyping: (typing, threadRootId) => {
      stream.send({ type: "typing", typing, ...(threadRootId ? { thread_root_id: threadRootId } : {}) });
    },
  };
}
