/** Single source of truth for guarding unsaved document edits across drawers, tabs, navigation, and unload. */

import { confirmDialog } from "./confirm";

export type DirtyReasonFn = () => string | null;

let nextEntryId = 1;
const dirtySources = new Map<number, DirtyReasonFn>();
let unloadListenerAttached = false;

function handleBeforeUnload(e: BeforeUnloadEvent) {
  if (hasAnyUnsavedChanges()) {
    e.preventDefault();
    e.returnValue = "";
  }
}

function syncBeforeUnloadListener() {
  if (typeof window === "undefined") return;
  if (dirtySources.size > 0 && !unloadListenerAttached) {
    window.addEventListener("beforeunload", handleBeforeUnload);
    unloadListenerAttached = true;
  } else if (dirtySources.size === 0 && unloadListenerAttached) {
    window.removeEventListener("beforeunload", handleBeforeUnload);
    unloadListenerAttached = false;
  }
}

/** Register an active editor's dirty check; returns an unregister callback. */
export function registerUnsavedSource(check: DirtyReasonFn): () => void {
  const id = nextEntryId++;
  dirtySources.set(id, check);
  syncBeforeUnloadListener();
  return () => {
    dirtySources.delete(id);
    syncBeforeUnloadListener();
  };
}

/** Return the first unsaved-changes message (from a specific check or any mounted editor), or null if clean. */
export function getUnsavedReason(scopeCheck?: DirtyReasonFn): string | null {
  if (scopeCheck) return scopeCheck();
  for (const check of dirtySources.values()) {
    const reason = check();
    if (reason) return reason;
  }
  return null;
}

export function hasAnyUnsavedChanges(scopeCheck?: DirtyReasonFn): boolean {
  return getUnsavedReason(scopeCheck) !== null;
}

/**
 * The single question used everywhere an action would close or replace a dirty document.
 * Resolves true if there are no unsaved edits or the person chose to discard them.
 */
export async function confirmDiscardUnsaved(scopeCheck?: DirtyReasonFn): Promise<boolean> {
  const reason = getUnsavedReason(scopeCheck);
  if (!reason) return true;
  return confirmDialog({
    title: "Discard your changes?",
    body: reason,
    confirm: "Discard",
    cancel: "Keep editing",
    danger: true,
  });
}

/** Runs `proceed` right away if nothing would be lost, otherwise only once the person agrees to discard their edits. */
export function ifDiscardable(proceed: () => void, scopeCheck?: DirtyReasonFn): void {
  if (!hasAnyUnsavedChanges(scopeCheck)) proceed();
  else void confirmDiscardUnsaved(scopeCheck).then((yes) => yes && proceed());
}
