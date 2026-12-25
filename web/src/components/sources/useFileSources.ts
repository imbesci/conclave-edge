import { useCallback, useEffect, useState } from "react";

import { sourcesApi, type FileSource } from "@/lib/file-sources";

/** The places this person can bring files in from. Empty while loading, and when there are none. */
export function useFileSources(): { sources: FileSource[]; reload: () => Promise<void> } {
  const [sources, setSources] = useState<FileSource[]>([]);
  const reload = useCallback(async () => {
    try {
      setSources(await sourcesApi.mine());
    } catch {
      /* files can still come from this computer */
    }
  }, []);
  useEffect(() => void reload(), [reload]);
  return { sources, reload };
}
