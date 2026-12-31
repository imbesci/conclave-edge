import type {
  Message,
  Person,
  Artifact,
  Approval,
  ModelsCatalog,
  RoomMemory,
  PresenceViewer,
  ThreadModelPref,
  StreamDraft,
} from "@/lib/api";
import type { CitationTarget } from "@/lib/citations/cite-locate";

export type SpaceThreadDrawerProps = {
  spaceId: string;
  me: string;
  spaceKind?: "personal" | "private" | "division";
  spaceEpoch?: number;
  rootMessage: Message;
  focusMessageId?: string | null;
  replyCountHint?: number;
  liveMessageTick?: number;
  focusReplyId?: string | null;
  people: Person[];
  files: Artifact[];
  approvals?: Approval[];
  taskStatuses?: Record<string, string>;
  modelsCatalog?: ModelsCatalog;
  pinnedByMessageId?: Map<string, RoomMemory>;
  typingInThread?: PresenceViewer[];
  modelPref: ThreadModelPref;
  streams: StreamDraft[];
  startOf?: (taskId: string) => string | undefined;
  onTypingChange?: (typing: boolean) => void;
  onClose: () => void;
  onReplied: () => void;
  onThreadSeen?: (rootId: string, stamp?: string | null) => void;
  onOpenArtifact?: (artifactId: string) => void;
  onInspectCitation?: (target: CitationTarget) => void;
  onOpenTask?: (taskId: string) => void;
  onCancelTask?: (taskId: string) => void;
  readOnly?: boolean;
  onPin?: (message: Message) => void;
  onUnpin?: (memoryId: string) => void;
  onShare?: (message: Message) => void;
  onLineage?: (message: Message) => void;
  onTaskLineage?: (taskId: string) => void;
  onApprovalDecided?: (updated: Approval) => void;
  onQuestionAnswered?: () => void;
};
