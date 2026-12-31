import { useFeature } from "@/lib/account/feature-flags";
import type { ArtifactDetail } from "@/lib/api";
import type { SelectedDiagramElement } from "@/lib/diagrams/selected-elements";
import type { ReviewAnchor } from "@/lib/review/review-types";
import { useSpace } from "@/lib/rooms/space-context";
import {
  type ForwardedRef,
  useState,
  useMemo,
  useRef,
  useEffect,
  useImperativeHandle,
  useCallback,
} from "react";
import type { ArtifactDrawerProps, ArtifactDrawerHandle } from "../artifact-drawer-props";
import type { DrawerTab } from "../artifact-types";
import { useArtifactReviews } from "./useArtifactReviews";
import { useDirtyGuards } from "./useDirtyGuards";
import { useDrawerSize } from "./useDrawerSize";
import { useEffectivePeople } from "./useEffectivePeople";

export function useDrawerState(
  {
    spaceId,
    me: meProp,
    artifactId,
    people,
    escapeDisabled = false,
    layout = "split",
    onClose,
    onFullChange,
  }: ArtifactDrawerProps,
  ref: ForwardedRef<ArtifactDrawerHandle>,
) {
  const { me: ctxMe, closed: ctxClosed } = useSpace();
  const me = meProp || ctxMe;
  const [fetchedClosed, setFetchedClosed] = useState(false);
  const closed = Boolean(ctxClosed) || fetchedClosed;
  const roomContext = useMemo(() => ({ spaceId, me, closed }), [spaceId, me, closed]);
  const effectivePeople = useEffectivePeople(spaceId, people, setFetchedClosed);
  const canInlineVisuals = useFeature("inline_visuals");
  const canDiagrams = useFeature("diagrams");
  const canInBrowserEditing = useFeature("in_browser_editing");
  const canDocReview = useFeature("document_review");
  const canVerification = useFeature("verification");
  const [detail, setDetail] = useState<ArtifactDetail | undefined>(undefined);
  const detailRef = useRef<ArtifactDetail | undefined>(undefined);
  detailRef.current = detail;
  const [loadedText, setLoadedText] = useState<string | null>(null);
  const textContent = loadedText ?? "";
  const [selectedDiagramElements, setSelectedDiagramElements] = useState<SelectedDiagramElement[]>([]);
  useEffect(() => {
    setSelectedDiagramElements([]);
  }, [artifactId]);
  const dirtyGuards = useDirtyGuards();
  const { ifDocDiscardable } = dirtyGuards;
  useImperativeHandle(ref, () => ({ ifDiscardable: ifDocDiscardable }), [ifDocDiscardable]);
  const drawerSize = useDrawerSize(layout, onFullChange);
  const requestClose = useCallback(() => {
    ifDocDiscardable(onClose);
  }, [ifDocDiscardable, onClose]);
  const artifactReviews = useArtifactReviews({
    spaceId,
    artifactId,
    escapeDisabled,
    setDetail,
    requestClose,
  });
  const { refreshComments, refreshReviews } = artifactReviews;
  const refreshCommentsRef = useRef(refreshComments);
  refreshCommentsRef.current = refreshComments;
  const refreshReviewsRef = useRef(refreshReviews);
  refreshReviewsRef.current = refreshReviews;
  const [focusAnchor, setFocusAnchor] = useState<ReviewAnchor | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | undefined>(undefined);
  const [tab, setTab] = useState<DrawerTab>("preview");
  const [officeAlive, setOfficeAlive] = useState(false);
  const [directEditorAlive, setDirectEditorAlive] = useState(false);
  return {
    me,
    closed,
    roomContext,
    effectivePeople,
    canInlineVisuals,
    canDiagrams,
    canInBrowserEditing,
    canDocReview,
    canVerification,
    detail,
    setDetail,
    detailRef,
    loadedText,
    setLoadedText,
    textContent,
    selectedDiagramElements,
    setSelectedDiagramElements,
    dirtyGuards,
    drawerSize,
    requestClose,
    artifactReviews,
    refreshCommentsRef,
    refreshReviewsRef,
    focusAnchor,
    setFocusAnchor,
    loading,
    setLoading,
    error,
    setError,
    tab,
    setTab,
    officeAlive,
    setOfficeAlive,
    directEditorAlive,
    setDirectEditorAlive,
  };
}
