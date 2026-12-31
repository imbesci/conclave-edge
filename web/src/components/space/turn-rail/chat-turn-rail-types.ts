export type ChatTurnItem = {
  id: string;
  index: number;
  title: string;
  preview: string;
  taskId?: string | null;
  hasFinalReply: boolean;
  meta: string;
};
