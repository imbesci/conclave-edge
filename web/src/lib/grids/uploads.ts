export const ALLOWED_UPLOAD_EXTS = new Set([
  ".pdf",
  ".xlsx",
  ".docx",
  ".pptx",
  ".potx",
  ".csv",
  ".md",
  ".txt",
  ".json",
]);
export async function sha256File(file: File): Promise<string | null> {
  if (typeof crypto === "undefined" || !crypto.subtle || file.size > 80 * 1024 * 1024) return null;
  try {
    const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()));
    let hex = "";
    for (let i = 0; i < bytes.length; i++) hex += bytes[i]!.toString(16).padStart(2, "0");
    return `sha256:${hex}`;
  } catch {
    return null;
  }
}

export async function collectDroppedFiles(dt: DataTransfer): Promise<File[]> {
  const out: { file: File; path: string }[] = [];
  const entries = Array.from(dt.items ?? [])
    .map((it) =>
      (it as DataTransferItem & { webkitGetAsEntry?: () => FileSystemEntry | null }).webkitGetAsEntry?.(),
    )
    .filter((e): e is FileSystemEntry => Boolean(e));
  if (!entries.length) return Array.from(dt.files ?? []);

  const walk = async (entry: FileSystemEntry): Promise<void> => {
    if (entry.isFile) {
      const f = await new Promise<File | null>((res) =>
        (entry as FileSystemFileEntry).file(res, () => res(null)),
      );
      if (f && !f.name.startsWith("._") && f.name !== ".DS_Store")
        out.push({ file: f, path: entry.fullPath.slice(1) });
    } else if (entry.isDirectory && entry.name !== "__MACOSX") {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      while (true) {
        const batch = await new Promise<FileSystemEntry[]>((res) => reader.readEntries(res, () => res([])));
        if (!batch.length) break;
        for (const child of batch) await walk(child);
      }
    }
  };
  for (const entry of entries) await walk(entry);
  return withFolderNames(out);
}

export function withFolderNames(files: { file: File; path: string }[]): File[] {
  const groups = new Map<string, number[]>();
  files.forEach(({ file }, i) => {
    const key = file.name.toLowerCase();
    groups.set(key, [...(groups.get(key) ?? []), i]);
  });
  const out = files.map((f) => f.file);
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const folders = group.map((i) => files[i]!.path.split("/").slice(0, -1));
    const deepest = Math.max(...folders.map((f) => f.length));
    let labels: string[] = [];
    for (let depth = 1; depth <= Math.max(1, deepest); depth++) {
      labels = folders.map((f) => f.slice(-depth).join(" - "));
      if (new Set(labels.map((l) => l.toLowerCase())).size === group.length) break;
    }
    group.forEach((i, n) => {
      const { file } = files[i]!;
      if (!labels[n]) return;
      const dot = file.name.lastIndexOf(".");
      const [stem, ext] = dot > 0 ? [file.name.slice(0, dot), file.name.slice(dot)] : [file.name, ""];
      out[i] = new File([file], `${stem} (${labels[n]})${ext}`, {
        type: file.type,
        lastModified: file.lastModified,
      });
    });
  }
  return out;
}
