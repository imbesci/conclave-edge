import { parseApiError } from "@/lib/http/request";
import { authHeaders } from "@/lib/http/session";

export function downloadBlob(blob: Blob, filename: string, revokeMs = 10000): void {
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement("a"), { href: url, download: filename }).click();
  setTimeout(() => URL.revokeObjectURL(url), revokeMs);
}

export type ExcelExportResult = {
  filename: string;
  saved: boolean;
  savedArtifactId: string | null;
  saveReason: string;
};

export async function exportExcelFile(
  path: string,
  defaultFilename: string,
  body?: unknown,
): Promise<ExcelExportResult> {
  const headers = authHeaders();
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const r = await fetch(path, {
    method: "POST",
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!r.ok) throw await parseApiError(r);
  const filename =
    /filename="([^"]+)"/.exec(r.headers.get("content-disposition") ?? "")?.[1] ?? defaultFilename;
  const savedArtifactId = r.headers.get("x-conclave-artifact-id");
  const saved = r.headers.get("x-conclave-saved") === "true" || Boolean(savedArtifactId);
  const saveReason = r.headers.get("x-conclave-save-reason") ?? "";
  downloadBlob(await r.blob(), filename);
  return { filename, saved, savedArtifactId, saveReason };
}
