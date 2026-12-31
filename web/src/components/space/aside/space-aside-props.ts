import type {
  SpaceDetail,
  Artifact,
  RoomMemory,
  SpaceTaskSummary,
  Approval,
  Message,
  PresenceViewer,
  ChannelBinding,
} from "@/lib/api";
import type { AsideTab } from "./aside-types";

export type SpaceAsideProps = {
  space: SpaceDetail;
  files: Artifact[];
  memories: RoomMemory[];
  focusNoteId?: string | null;
  tasks: SpaceTaskSummary[];
  approvals: Approval[];
  questions?: Message[];
  onShowMessage?: (messageId: string) => void;
  presence: PresenceViewer[];
  bindings: ChannelBinding[];
  mobileOpen?: boolean;
  tab?: AsideTab;
  onTabChange?: (tab: AsideTab) => void;
  onCloseMobile?: () => void;
  onOpenArtifact: (artifactId: string) => void;
  onCompareFiles: (leftId: string, rightId: string) => void;
  onAttachArtifactToSandbox: (artifact: Artifact) => void;
  onOpenTask: (taskId: string) => void;
  onUploadFiles: (files: FileList) => void;
  onOpenInvite: () => void;
  onMemoriesChanged: () => void;
  onDeleteMemory?: (memoryId: string) => Promise<void>;
  onRemoveScenario: (artifact: Artifact) => Promise<void>;
  onBindingsChanged: () => void;
  onApprovalsChanged: () => void;
};
