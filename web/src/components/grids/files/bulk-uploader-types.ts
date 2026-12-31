type QueueStatus = "queued" | "checking" | "uploading" | "done" | "skipped" | "error";
export type UploadItem = {
  id: string;
  file: File;
  status: QueueStatus;
  detail: string;
  artifactId?: string;
  leftOut?: { name: string; reason: string }[];
};
