import type { AppRoute } from "@/lib/navigation/route-types";

export function mobilePageTitle(route: AppRoute): string {
  switch (route.view) {
    case "board":
      return "Home";
    case "pages":
    case "page":
      return "Pages";
    case "inbox":
    case "notifications":
    case "digest":
      return "Inbox";
    case "memories":
      return "Memories";
    case "grids":
    case "grid":
      return "Data rooms";
    case "scenarios":
    case "scenario":
    case "calculator-builder":
      return "Calculators";
    case "diagrams":
    case "diagram":
      return "Diagrams";
    case "workflows":
    case "monitors":
    case "skills":
      return "Automations";
    case "search":
      return "Search";
    case "admin":
      return "Admin";
    case "preferences":
      return "Preferences";
    case "compliance":
      return "Compliance";
    case "new-room":
      return "New space";
    case "task":
      return "Agent run";
    default:
      return "Conclave";
  }
}
