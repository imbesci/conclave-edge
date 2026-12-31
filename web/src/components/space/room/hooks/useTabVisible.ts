import { useState, useEffect, useRef } from "react";
import type { UseTabVisibleOptions } from "../room-types";

export function useTabVisible({
  onConsumedPrompt,
  onRefreshSpaces,
  onClearFocusMessage,
  onAuthExpired,
  onSpaceMissing,
}: UseTabVisibleOptions) {
  const [tabVisible, setTabVisible] = useState<boolean>(
    () => typeof document === "undefined" || document.visibilityState === "visible",
  );
  useEffect(() => {
    if (typeof document === "undefined") return;
    const onVis = () => setTabVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);
  const callbacksRef = useRef({
    onRefreshSpaces,
    onAuthExpired,
    onSpaceMissing,
    onClearFocusMessage,
    onConsumedPrompt,
  });
  callbacksRef.current = {
    onRefreshSpaces,
    onAuthExpired,
    onSpaceMissing,
    onClearFocusMessage,
    onConsumedPrompt,
  };
  return { tabVisible, callbacksRef };
}
