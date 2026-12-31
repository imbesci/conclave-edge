import type { SpaceDetail, Skill, Artifact, ModelsCatalog, ThreadModelPref } from "@/lib/api";
import type { MessageToSend, SteerFallbackPayload, SkillRunToSend } from "./composer-types";

export type SpaceComposerProps = {
  me: string;
  roomId: string;
  space?: SpaceDetail;
  skills: Skill[];
  files: Artifact[];
  activeTaskId?: string | null;
  sending: boolean;
  uploading: boolean;
  modelsCatalog?: ModelsCatalog;
  modelPref: ThreadModelPref;
  onModelPrefChange: (next: ThreadModelPref) => void;
  onTypingChange?: (typing: boolean) => void;
  onSend: (payload: MessageToSend) => Promise<boolean>;
  onSteer: (
    text: string,
    mode: "steer" | "follow_up",
    fallback: SteerFallbackPayload,
  ) => Promise<boolean | "ended">;
  onCancelActive?: () => void;
  onFilesBrought?: () => void;
  onRunSkill: (payload: SkillRunToSend) => Promise<boolean>;
};
