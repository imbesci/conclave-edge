import type { ReviewAnchor } from "@/lib/review/review-types";

export type OpenAt = {
  page?: number | null;
  highlight?: string | null;
  ord?: number | null;
  anchor?: ReviewAnchor | null;
};
