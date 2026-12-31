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

export function registerUnsavedSource(check: DirtyReasonFn): () => void {
  const id = nextEntryId++;
  dirtySources.set(id, check);
  syncBeforeUnloadListener();
  return () => {
    dirtySources.delete(id);
    syncBeforeUnloadListener();
  };
}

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

export function ifDiscardable(proceed: () => void, scopeCheck?: DirtyReasonFn): void {
  if (!hasAnyUnsavedChanges(scopeCheck)) proceed();
  else void confirmDiscardUnsaved(scopeCheck).then((yes) => yes && proceed());
}
