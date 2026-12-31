import { useCallback, type RefObject } from "react";

export function usePendingSendRefreshes(timersRef: RefObject<Map<string, number>>) {
  const cancelPendingSendRefresh = useCallback((taskId: string) => {
    const timer = timersRef.current.get(taskId);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(taskId);
    }
  }, []);
  const clearAllPendingSendRefreshes = useCallback(() => {
    for (const timer of timersRef.current.values()) window.clearTimeout(timer);
    timersRef.current.clear();
  }, []);
  return { cancelPendingSendRefresh, clearAllPendingSendRefreshes };
}
