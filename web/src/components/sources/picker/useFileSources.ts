import { useCallback, useEffect, useState } from "react";

import { sourcesApi, type FileSource } from "@/lib/files/file-sources";

export function useFileSources(): { sources: FileSource[]; reload: () => Promise<void> } {
  const [sources, setSources] = useState<FileSource[]>([]);
  const reload = useCallback(async () => {
    try {
      setSources(await sourcesApi.mine());
    } catch {}
  }, []);
  useEffect(() => void reload(), [reload]);
  return { sources, reload };
}
