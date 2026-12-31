import { downloadBlob } from "@/lib/http/downloads";
import { ApiError, enc, qs, req, reqForm } from "@/lib/http/request";
import { authHeaders } from "@/lib/http/session";
import { artifactBytes } from "../cache/artifact-bytes";
import { artifactDetail } from "../cache/artifact-details";
import type {
  Artifact,
  ArtifactComment,
  DiffResult,
  FilePreview,
  ScannedLine,
  UploadedFile,
} from "../types/artifacts";

export const artifactsCalls = {
  scannedPages: (spaceId: string, artifactId: string) =>
    req<{ pages: number[] }>("GET", `/api/spaces/${spaceId}/files/${artifactId}/scanned-pages`),
  scannedLines: (spaceId: string, artifactId: string, page: number) =>
    req<{ lines: ScannedLine[] }>(
      "GET",
      `/api/spaces/${spaceId}/files/${artifactId}/scanned-pages?page=${page}`,
    ),
  uploadFile(
    spaceId: string,
    file: File,
    opts?: { postMessage?: boolean; caption?: string },
  ): Promise<UploadedFile> {
    const fd = new FormData();
    fd.append("file", file, file.name);
    fd.append("post_message", String(opts?.postMessage ?? true));
    if (opts?.caption) fd.append("caption", opts.caption);
    return reqForm<UploadedFile>(`/api/spaces/${spaceId}/files`, fd);
  },
  previewFile: (spaceId: string, artifactId: string, page?: number | null) =>
    req<FilePreview>(
      "GET",
      `/api/spaces/${spaceId}/files/${artifactId}/preview${qs({ page: page && page >= 1 ? page : undefined })}`,
    ),
  artifacts: (id: string) => req<Artifact[]>("GET", `/api/spaces/${id}/artifacts`),
  diffFiles: (spaceId: string, leftId: string, rightId: string) =>
    req<DiffResult>("GET", `/api/spaces/${spaceId}/diff/files${qs({ left_id: leftId, right_id: rightId })}`),
  diffArtifacts: (spaceId: string, leftId: string, rightId: string) =>
    req<DiffResult>(
      "GET",
      `/api/spaces/${spaceId}/diff/artifacts${qs({ left_id: leftId, right_id: rightId })}`,
    ),
  artifactDetail,
  artifactContentUrl: (artifactId: string) => `/api/artifacts/${enc(artifactId)}/content`,
  artifactBytes,
  saveArtifactVersion(
    spaceId: string,
    artifactId: string,
    file: Blob,
    filename: string,
    note = "",
    postMessage = true,
    onlyIfLatest = false,
  ): Promise<Artifact> {
    const fd = new FormData();
    fd.append("file", file, filename);
    fd.append("note", note);
    fd.append("post_message", String(postMessage));
    fd.append("only_if_latest", String(onlyIfLatest));
    return reqForm<Artifact>(`/api/spaces/${enc(spaceId)}/artifacts/${enc(artifactId)}/versions`, fd);
  },
  addArtifactComment: (spaceId: string, artifactId: string, body: string, anchor: Record<string, any> = {}) =>
    req<ArtifactComment>("POST", `/api/spaces/${enc(spaceId)}/artifacts/${enc(artifactId)}/comments`, {
      body,
      anchor,
    }),
  updateArtifactComment: (
    spaceId: string,
    artifactId: string,
    commentId: string,
    status: "open" | "resolved",
  ) =>
    req<ArtifactComment>(
      "PATCH",
      `/api/spaces/${enc(spaceId)}/artifacts/${enc(artifactId)}/comments/${enc(commentId)}`,
      { status },
    ),
  reviseArtifactWithAgent: (
    spaceId: string,
    artifactId: string,
    body: {
      instruction: string;
      role?: "lead" | "analyst" | "researcher" | "reviewer";
      include_open_comments?: boolean;
      runtime_error?: string;
      selected_elements?: Array<{ id: string; type: string; label?: string }>;
    },
  ) =>
    req<{ task_id: string }>("POST", `/api/spaces/${enc(spaceId)}/artifacts/${enc(artifactId)}/revise`, body),
  async download(a: { artifact_id: string; name: string }) {
    const r = await fetch(`/api/artifacts/${a.artifact_id}`, { headers: authHeaders() });
    if (!r.ok) throw new ApiError(r.status, "You can't open this file.");
    downloadBlob(await r.blob(), a.name);
  },
};
