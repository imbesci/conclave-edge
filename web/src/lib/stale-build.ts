import { toast } from "sonner";

import { hasAnyUnsavedChanges } from "./unsaved-guard";

const KEY = "conclave.reloadedForBuild";

/**
 * After an update, a tab that was already open asks for page files that no longer exist.
 * Load the new version instead of showing an error, but never over work that isn't saved.
 */
export function reloadForNewBuild(reload: () => void = () => window.location.reload()): "reloaded" | "asked" | "gave up" {
  let last = 0;
  try {
    last = Number(sessionStorage.getItem(KEY)) || 0;
  } catch {
    /* without storage there is no telling a loop from a first try, so ask */
    last = Date.now();
  }
  // It just reloaded and still fails: the server is the problem, not the version.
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
  } catch {
    /* handled above */
  }
  reload();
  return "reloaded";
}

export function watchForNewBuild(): void {
  window.addEventListener("vite:preloadError", (e) => {
    if (reloadForNewBuild() === "reloaded") e.preventDefault();
  });
}
