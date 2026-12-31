import { SegmentedControl } from "@/components/affectui/segmented-control";
import { Spinner } from "@/components/affectui/spinner";
import type { SpaceDetail } from "@/lib/api";
import { ShieldCheck, ArrowUp, Square } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";

type ComposerSubmitGroupProps = {
  space: SpaceDetail | undefined;
  activeTaskId: string | null | undefined;
  sending: boolean;
  uploading: boolean;
  onCancelActive: (() => void) | undefined;
  isCompact: boolean;
  willAskAgent: boolean;
  steering: boolean;
  steerMode: "steer" | "follow_up";
  setSteerMode: Dispatch<SetStateAction<"steer" | "follow_up">>;
  hasInput: boolean;
};
export function ComposerSubmitGroup({
  space,
  activeTaskId,
  sending,
  uploading,
  onCancelActive,
  isCompact,
  willAskAgent,
  steering,
  steerMode,
  setSteerMode,
  hasInput,
}: ComposerSubmitGroupProps) {
  return (
    <div className="composer-submit-group">
      {activeTaskId && willAskAgent && (!isCompact || hasInput) && (
        <SegmentedControl<"steer" | "follow_up">
          className="steer-mode-switch"
          size="sm"
          variant="tray"
          aria-label="Delivery mode"
          value={steerMode}
          onChange={(next) => setSteerMode(next)}
          options={[
            { value: "steer", label: "Steer" },
            { value: "follow_up", label: "Queue" },
          ]}
        />
      )}
      {activeTaskId && !hasInput && onCancelActive ? (
        <button
          type="button"
          className="send-btn is-icon is-stop"
          aria-label="Stop running agent"
          title="Stop running agent"
          onClick={onCancelActive}
        >
          <Square size={12} />
        </button>
      ) : (
        <>
          {activeTaskId && onCancelActive && (
            <button
              type="button"
              className="icon-tool-btn compact-stop-btn"
              aria-label="Stop running agent"
              title="Stop running agent"
              onClick={onCancelActive}
            >
              <Square size={11} />
            </button>
          )}
          <button
            type="submit"
            className="send-btn is-icon"
            disabled={!hasInput || !space || sending || uploading || steering}
            title={
              !willAskAgent
                ? "Send message to teammates"
                : activeTaskId
                  ? steerMode === "follow_up"
                    ? "Queue follow-up for running agent"
                    : "Steer live agent"
                  : "Ask the agent"
            }
            aria-label={
              !willAskAgent
                ? "Send to people"
                : activeTaskId
                  ? steerMode === "follow_up"
                    ? "Queue follow-up"
                    : "Steer agent"
                  : "Ask agent"
            }
          >
            {sending || uploading || steering ? (
              <Spinner size={13} className="text-current" />
            ) : (
              <>
                <span className="sr-only">
                  {!willAskAgent
                    ? "Send"
                    : activeTaskId
                      ? steerMode === "follow_up"
                        ? "Queue"
                        : "Steer"
                      : "Ask agent"}
                </span>
                <ArrowUp size={16} />
              </>
            )}
          </button>
        </>
      )}
    </div>
  );
}
type ComposerRightControlsProps = {
  space: SpaceDetail | undefined;
  activeTaskId: string | null | undefined;
  sending: boolean;
  uploading: boolean;
  onCancelActive: (() => void) | undefined;
  canVerification: boolean;
  isCompact: boolean;
  autoVerifyOn: boolean;
  checkAnswer: boolean;
  setCheckAnswer: Dispatch<SetStateAction<boolean>>;
  willAskAgent: boolean;
  steerMode: "steer" | "follow_up";
  setSteerMode: Dispatch<SetStateAction<"steer" | "follow_up">>;
  steering: boolean;
  hasInput: boolean;
};
export function ComposerRightControls({
  space,
  activeTaskId,
  sending,
  uploading,
  onCancelActive,
  canVerification,
  isCompact,
  autoVerifyOn,
  checkAnswer,
  setCheckAnswer,
  willAskAgent,
  steerMode,
  setSteerMode,
  steering,
  hasInput,
}: ComposerRightControlsProps) {
  return (
    <div className="composer-compact-right">
      {willAskAgent && canVerification && !activeTaskId && checkAnswer && !autoVerifyOn && (
        <button
          type="button"
          className="compact-verify-pill"
          title="Checking this answer — click to turn off"
          aria-label="Check this answer enabled"
          onClick={() => setCheckAnswer(false)}
        >
          <ShieldCheck size={13} />
        </button>
      )}

      <ComposerSubmitGroup
        space={space}
        activeTaskId={activeTaskId}
        sending={sending}
        uploading={uploading}
        onCancelActive={onCancelActive}
        isCompact={isCompact}
        willAskAgent={willAskAgent}
        steering={steering}
        steerMode={steerMode}
        setSteerMode={setSteerMode}
        hasInput={hasInput}
      />
    </div>
  );
}
