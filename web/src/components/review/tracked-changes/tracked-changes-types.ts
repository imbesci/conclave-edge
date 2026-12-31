export type PendingSettlePayload = {
  decisions?: Record<string, "accept" | "reject">;
  all?: "accept" | "reject";
  remove_comments: boolean;
};
export type ConflictState = {
  reason: string;
  artifactId?: string;
  version?: number;
  payload: PendingSettlePayload;
};
