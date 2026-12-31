import type { useAxisScrub } from "./hooks/useAxisScrub";

type StageDragPadsProps = {
  isScrubActive: boolean;
  canPanTimeline: boolean;
  axisScrub: ReturnType<typeof useAxisScrub>;
};

export function StageDragPads({ isScrubActive, canPanTimeline, axisScrub }: StageDragPadsProps) {
  const { handleAxisPointerDown, handleAxisPointerMove, handleAxisPointerEnd } = axisScrub;

  return (
    <>
      {isScrubActive ? (
        <div
          aria-hidden="true"
          data-scrub-axis="true"
          data-testid="swimlane-scrub-pad-top"
          onPointerDown={handleAxisPointerDown}
          onPointerMove={handleAxisPointerMove}
          onPointerUp={handleAxisPointerEnd}
          onPointerCancel={handleAxisPointerEnd}
          onLostPointerCapture={handleAxisPointerEnd}
          className="absolute -top-[10px] left-[36px] right-0 h-[10px] cursor-ew-resize"
        />
      ) : canPanTimeline ? (
        <div
          aria-hidden="true"
          data-testid="swimlane-pan-pad-top"
          className="absolute -top-[10px] left-[36px] -right-[10px] h-[10px] cursor-grab active:cursor-grabbing"
        />
      ) : null}
      {canPanTimeline && (
        <>
          <div
            aria-hidden="true"
            data-testid="swimlane-pan-pad-bottom"
            className="absolute -bottom-[10px] left-[36px] -right-[10px] h-[10px] cursor-grab active:cursor-grabbing"
          />
          <div
            aria-hidden="true"
            className="absolute bottom-0 -right-[10px] top-0 w-[10px] cursor-grab active:cursor-grabbing"
          />
        </>
      )}
    </>
  );
}
