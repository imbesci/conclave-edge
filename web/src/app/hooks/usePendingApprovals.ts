import { api } from "@/lib/api";
import { featureFlagsApi } from "@/lib/account/feature-flags";
import { pagesApi } from "@/lib/pages/pages-api";
import { calculatorLibraryApi } from "@/lib/calculators/library-api";
import { widgetsApi } from "@/lib/widgets/widgets-api";
import { type RefObject, type Dispatch, type SetStateAction, useRef, useCallback } from "react";

type UsePendingApprovalsOptions = {
  sessionRef: RefObject<number>;
  setPendingApprovals: Dispatch<SetStateAction<number>>;
  lastToolApprovalsRef: RefObject<number>;
  lastFeatRequestsRef: RefObject<number>;
  lastCalcPromoRef: RefObject<number>;
  lastPageSharesRef: RefObject<number>;
  lastWidgetSharesRef: RefObject<number>;
  calculatorsEnabledRef: RefObject<boolean>;
  pagesEnabledRef: RefObject<boolean>;
  boardEnabledRef: RefObject<boolean>;
};

export function usePendingApprovals({
  sessionRef,
  setPendingApprovals,
  lastToolApprovalsRef,
  lastFeatRequestsRef,
  lastCalcPromoRef,
  lastPageSharesRef,
  lastWidgetSharesRef,
  calculatorsEnabledRef,
  pagesEnabledRef,
  boardEnabledRef,
}: UsePendingApprovalsOptions) {
  const pendingAskedAtRef = useRef(0);
  const pendingAskRef = useRef({ asked: 0, shown: 0 });
  const pendingFailedRef = useRef(false);

  const refreshPending = useCallback(async () => {
    const session = sessionRef.current;
    pendingAskedAtRef.current = Date.now();
    const ask = ++pendingAskRef.current.asked;
    const [apprList, featCount, calcPromoCount, pageShares, widgetShares] = await Promise.all([
      api.approvals().catch(() => null),
      featureFlagsApi.pendingCount().catch(() => null),
      calculatorsEnabledRef.current
        ? calculatorLibraryApi.pendingPromotionCount().catch(() => null)
        : Promise.resolve({ count: 0 }),
      pagesEnabledRef.current ? pagesApi.toCheck().catch(() => null) : Promise.resolve([]),
      boardEnabledRef.current ? widgetsApi.toCheck().catch(() => null) : Promise.resolve([]),
    ]);
    if (sessionRef.current !== session || ask < pendingAskRef.current.shown) return;
    pendingAskRef.current.shown = ask;
    pendingFailedRef.current = !apprList || !featCount || !calcPromoCount || !pageShares || !widgetShares;
    if (apprList) lastToolApprovalsRef.current = apprList.filter((a) => a.status === "pending").length;
    if (featCount) lastFeatRequestsRef.current = featCount.count;
    if (calcPromoCount) lastCalcPromoRef.current = calcPromoCount.count;
    if (pageShares) lastPageSharesRef.current = pageShares.length;
    if (widgetShares) lastWidgetSharesRef.current = widgetShares.length;
    if (apprList || featCount || calcPromoCount || pageShares || widgetShares) {
      setPendingApprovals(
        lastToolApprovalsRef.current +
          lastFeatRequestsRef.current +
          lastCalcPromoRef.current +
          lastPageSharesRef.current +
          lastWidgetSharesRef.current,
      );
    }
  }, []);
  return { pendingAskedAtRef, pendingAskRef, pendingFailedRef, refreshPending };
}
