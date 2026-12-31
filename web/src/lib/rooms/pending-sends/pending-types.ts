import type { Artifact, Skill } from "@/lib/api";
import type { AudienceMode, ReviewRole } from "@/lib/review/review-types";

export type PendingRole = "lead" | "analyst" | "researcher" | "reviewer";

export type PendingRoomSend = {
  clientId: string;
  me: string;
  spaceId: string;
  kind: "send" | "steer";
  steerMode?: "steer" | "follow_up";
  steerTaskId?: string;
  text: string;
  to: AudienceMode;
  asAgent: boolean;
  role: PendingRole;
  files: File[];
  stagedArtifacts: Artifact[];
  existingArtifactIds: string[];
  attachmentLabels: string[];
  checkAnswer?: boolean;
  skillMatch?: { skill: Skill; extraNote: string };
  createdAt: string;
  preExistingIds: Set<string>;
  status: "uploading" | "sending" | "sent" | "failed";
  error?: string;
  resolvedMessageId?: string;
  resolvedTaskId?: string;
};

export type PendingThreadReply = {
  clientId: string;
  me: string;
  spaceId: string;
  rootMessageId: string;
  text: string;
  to: AudienceMode;
  asAgent: boolean;
  role: ReviewRole | null;
  checkAnswer: boolean;
  createdAt: string;
  preExistingIds: Set<string>;
  status: "sending" | "sent" | "failed";
  error?: string;
  resolvedMessageId?: string;
  resolvedTaskId?: string;
};
