import type { ReviewAnchor } from "@/lib/review/review-types";
import type { Dispatch, SetStateAction } from "react";
import { useDrawerSize } from "./hooks/useDrawerSize";

export type DrawerTab = "preview" | "edit" | "changes" | "extracted" | "formulas" | "comments";

export type UseCommentMarksOptions = {
  canInBrowserEditing: boolean;
  canDocReview: boolean;
  canVerification: boolean;
  tab: DrawerTab;
  setTab: Dispatch<SetStateAction<DrawerTab>>;
  setDirectEditorAlive: Dispatch<SetStateAction<boolean>>;
  setSelectedCommentId: Dispatch<SetStateAction<string | null>>;
  setFocusAnchor: Dispatch<SetStateAction<ReviewAnchor | null>>;
  handleSwitchTab: (next: DrawerTab, then?: () => void) => void;
};
export type DrawerResizerProps = {
  drawerSize: ReturnType<typeof useDrawerSize>;
  toggleExpand: () => void;
};
