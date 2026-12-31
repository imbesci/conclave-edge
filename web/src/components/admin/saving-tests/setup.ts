import { beforeEach, vi } from "vitest";
import { api } from "@/lib/api";
import { confirmDialog } from "@/lib/interface/confirm";
import type { CatalogServer } from "@/lib/agents/tool-choice";

export const CATALOG: CatalogServer[] = [
  {
    server_id: "docs",
    label: "Research library",
    about: "Reports",
    built_in: true,
    tools: [
      { name: "docs.search", label: "Search documents" },
      { name: "docs.read", label: "Read a document" },
    ],
  },
  {
    server_id: "crm",
    label: "Client notes",
    about: "",
    built_in: true,
    tools: [{ name: "crm.search", label: "Search notes" }],
  },
  {
    server_id: "artifacts",
    label: "Documents agents make",
    about: "",
    built_in: true,
    tools: [{ name: "artifacts.read", label: "Read" }],
  },
];

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(api, "toolCatalog").mockResolvedValue(CATALOG);
  vi.mocked(confirmDialog).mockResolvedValue(true);
  vi.spyOn(api, "models").mockResolvedValue({
    provider: "openrouter",
    default_model: "",
    specialist_model: "",
    models: [],
  });
});
