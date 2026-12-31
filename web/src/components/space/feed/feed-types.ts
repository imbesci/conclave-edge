export const TERMINAL = ["done", "completed", "failed", "cancelled", "canceled"];
export const ROW_GAP_PX = 20;
export type MessageFeedHandle = {
  captureAnchor: () => void;
  scrollToMessage: (messageId: string, opts?: { align?: "center" | "top" }) => void;
  scrollToBottom: (force?: boolean) => void;
  getMessageTops: (messageIds: readonly string[]) => Map<string, number>;
};
