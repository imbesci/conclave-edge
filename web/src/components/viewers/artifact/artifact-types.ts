import type { ReviewAnchor } from "@/lib/review/review-types";
import type { Dispatch, SetStateAction } from "react";
import { useDrawerSize } from "./hooks/useDrawerSize";

export type UseCommentMarksOptions = {
  canInBrowserEditing: boolean;
  canDocReview: boolean;
  canVerification: boolean;
  tab: "preview" | "edit" | "changes" | "extracted" | "formulas" | "comments";
  setTab: Dispatch<SetStateAction<"preview" | "edit" | "changes" | "extracted" | "formulas" | "comments">>;
  setDirectEditorAlive: Dispatch<SetStateAction<boolean>>;
  setSelectedCommentId: Dispatch<SetStateAction<string | null>>;
  setFocusAnchor: Dispatch<SetStateAction<ReviewAnchor | null>>;
  handleSwitchTab: (
    next: "preview" | "edit" | "changes" | "extracted" | "formulas" | "comments",
    then?: () => void,
  ) => void;
};
export type DrawerResizerProps = {
  drawerSize: ReturnType<typeof useDrawerSize>;
  toggleExpand: () => void;
};
