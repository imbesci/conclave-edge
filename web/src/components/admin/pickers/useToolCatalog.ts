import { api } from "@/lib/api";
import type { CatalogServer } from "@/lib/agents/tool-choice";
import { useState, useEffect } from "react";

export function useToolCatalog(key?: unknown): { servers: CatalogServer[] | null; failed: boolean } {
  const [state, setState] = useState<{ servers: CatalogServer[] | null; failed: boolean }>({
    servers: null,
    failed: false,
  });
  useEffect(() => {
    let current = true;
    api
      .toolCatalog()
      .then((servers) => current && setState({ servers, failed: false }))
      .catch(() => current && setState((s) => ({ ...s, failed: true })));
    return () => {
      current = false;
    };
  }, [key]);
  return state;
}
