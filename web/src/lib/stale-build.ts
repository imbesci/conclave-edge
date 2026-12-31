import { toast } from "sonner";

import { hasAnyUnsavedChanges } from "./unsaved-guard";

const KEY = "conclave.reloadedForBuild";

export function reloadForNewBuild(
  reload: () => void = () => window.location.reload(),
): "reloaded" | "asked" | "gave up" {
  let last = 0;
  try {
    last = Number(sessionStorage.getItem(KEY)) || 0;
  } catch {
    last = Date.now();
  }
  if (Date.now() - last < 30_000) return "gave up";
  if (hasAnyUnsavedChanges()) {
    toast("Conclave was updated", {
      id: "new-build",
      description: "Save your work, then reload to continue.",
      duration: Infinity,
      dismissible: false,
      closeButton: false,
      action: { label: "Reload", onClick: reload },
    });
    return "asked";
  }
  try {
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {}
  reload();
  return "reloaded";
}

export function watchForNewBuild(): void {
  window.addEventListener("vite:preloadError", (e) => {
    if (reloadForNewBuild() === "reloaded") e.preventDefault();
  });
}
