import { Spinner } from "@/components/affectui/spinner";
import { type OfficeStageProps, KIND_WORDS } from "./office-viewer-types";

export function OfficeStage({ kind, mountRef, initError, handleCanvasMouseUp, ready }: OfficeStageProps) {
  return (
    <div className="office-stage" style={initError ? { display: "none" } : undefined}>
      <div
        ref={mountRef}
        onMouseUp={handleCanvasMouseUp}
        className={`office-canvas kind-${kind}`}
        style={{ display: kind === "pptx" ? "flex" : "block" }}
      />
      {!ready && (
        <div className="office-loading" role="status">
          <Spinner size={14} />
          <span>Opening the {KIND_WORDS[kind]}…</span>
        </div>
      )}
    </div>
  );
}
