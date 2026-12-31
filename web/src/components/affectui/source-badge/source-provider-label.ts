import { BRAND_ASSETS } from "./source-badge-constants";
import type { KnownSourceProvider } from "./source-badge-types";

export function sourceProviderLabel(provider: KnownSourceProvider): string {
  const brand = BRAND_ASSETS.get(provider);
  if (brand) return brand.label;
  switch (provider) {
    case "bloomberg":
      return "Bloomberg";
    case "sec":
      return "SEC EDGAR";
    case "store1":
      return "Warehouse";
    case "docs":
      return "Research";
    case "crm":
      return "Client Notes";
    case "room_files":
      return "Room File";
    case "memory":
      return "Pinned Memory";
    case "grids":
      return "Review Grid";
    case "conclave":
      return "Conclave";
    case "artifacts":
      return "Artifact";
    case "sandbox":
      return "Sandbox";
    case "diagrams":
      return "Diagram";
    case "actions":
      return "Actions";
    case "email":
      return "Email";
    case "folder":
      return "Folder";
    case "csv":
      return "CSV";
    default:
      return "Web";
  }
}
