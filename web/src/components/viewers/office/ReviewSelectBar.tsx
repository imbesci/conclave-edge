import { MapPin } from "lucide-react";
import type { ReviewSelectBarProps } from "./office-viewer-types";

export function ReviewSelectBar({
  onClickCommentMark,
  currentSlide,
  currentSlideComments,
}: ReviewSelectBarProps) {
  return (
    <div className="review-select-bar" style={{ background: "var(--panel)" }}>
      <span className="lbl">Comments on Slide {currentSlide}:</span>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {currentSlideComments.map((c) => (
          <button
            key={c.comment_id}
            type="button"
            className="review-anchor-pill is-clickable"
            onClick={() => onClickCommentMark(c.comment_id)}
          >
            <MapPin size={10} />
            {c.author_name || c.author}: {c.body.slice(0, 32)}
          </button>
        ))}
      </div>
    </div>
  );
}
