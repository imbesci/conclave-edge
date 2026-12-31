import type { Message, LiveUpdate, StreamDraft, Person } from "@/lib/api";
import type { RefObject, Dispatch, SetStateAction } from "react";
import { usePanelState } from "./hooks/usePanelState";
import { useRoomLoading } from "./hooks/useRoomLoading";
import type { PendingRoomSend } from "@/lib/rooms/pending-sends/pending-types";
import type { SpaceComposerHandle } from "../composer/composer-types";
import type { CitationTarget } from "@/lib/citations/cite-locate";
import type { ReviewAnchor } from "@/lib/review/review-types";
import type { DiffRequest } from "@/components/viewers/diff/diff-types";

export type ActiveArtifact = {
  id: string;
  page?: number | null;
  ord?: number | null;
  highlight?: string | null;
  anchor?: ReviewAnchor | null;
  jump?: number;
  commentId?: string | null;
  reviewId?: string | null;
};
export type OpenArtifact = (
  id: string,
  page?: number | null,
  highlight?: string | null,
  ord?: number | null,
  opts?: { confirmed?: boolean; anchor?: ReviewAnchor | null; fromThread?: Message | null },
) => void;
export type SpaceViewHandle = {
  reconnectLive: () => void;
  prefillPrompt: (prompt: string) => void;
};
export type UseTabVisibleOptions = {
  onConsumedPrompt: (() => void) | undefined;
  onRefreshSpaces: () => void;
  onClearFocusMessage: (() => void) | undefined;
  onAuthExpired: () => void;
  onSpaceMissing: (() => void) | undefined;
};
export type MergeIncomingMessagesOptions = {
  spaceId: string;
  messagesRef: RefObject<Message[]>;
  setMessages: Dispatch<SetStateAction<Message[]>>;
  olderCursorRef: RefObject<string | null>;
  scrollToBottom: (force?: boolean) => void;
  refreshSpaceData: (sid: string) => Promise<void>;
  u: LiveUpdate;
  ep: number;
};
export type ClearAnsweredStreamsOptions = {
  spaceId: string;
  me: string;
  callbacksRef: RefObject<SpaceViewCallbacks>;
  setStreams: Dispatch<SetStateAction<Record<string, StreamDraft>>>;
  refreshTasks: (sid: string) => void;
  u: LiveUpdate;
};
export type PagingErrorNoticeProps = {
  olderCursorRef: RefObject<string | null>;
  newerCursorRef: RefObject<string | null>;
  pagingError: string;
  roomLoading: ReturnType<typeof useRoomLoading>;
};
export type PendingMessageRowProps = {
  me: string;
  streams: Record<string, StreamDraft>;
  composerRef: RefObject<SpaceComposerHandle | null>;
  runOptimisticSend: (entry: PendingRoomSend) => Promise<void>;
  stablePeople: Person[];
  opt: PendingRoomSend;
};
export type RoomCitationDrawerProps = {
  citationTarget: CitationTarget;
  panels: ReturnType<typeof usePanelState>;
  openArtifact: OpenArtifact;
  closeCitation: () => void;
};
export type RoomDiffDrawerProps = {
  diffReq: DiffRequest;
  setDiffReq: Dispatch<SetStateAction<DiffRequest | null>>;
  openArtifact: OpenArtifact;
  openCitation: (target: CitationTarget, opts?: { fromThread?: Message | null }) => void;
};

export type SpaceViewCallbacks = {
  onRefreshSpaces: () => void;
  onAuthExpired: () => void;
  onSpaceMissing: (() => void) | undefined;
  onClearFocusMessage: (() => void) | undefined;
  onConsumedPrompt: (() => void) | undefined;
};
