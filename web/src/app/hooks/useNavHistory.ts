import { useRef } from "react";
import type { UseNavHistoryOptions } from "../app-types";
import { useAppNavigation } from "./useAppNavigation";

export function useNavHistory({ setRoute, routeRef, navLayout }: UseNavHistoryOptions) {
  const navRef = useRef<HTMLElement>(null);
  const lastWinWidthRef = useRef<number>(window.innerWidth);
  const historyIdxRef = useRef<number>(
    typeof (window.history.state as any)?.__conclaveIdx === "number"
      ? (window.history.state as any).__conclaveIdx
      : 0,
  );
  const revertingPopRef = useRef(false);
  const allowPopRef = useRef(false);
  const navigate = useAppNavigation({
    navRef,
    lastWinWidthRef,
    setRoute,
    routeRef,
    historyIdxRef,
    revertingPopRef,
    allowPopRef,
    navLayout,
  });
  return { navRef, historyIdxRef, navigate };
}
