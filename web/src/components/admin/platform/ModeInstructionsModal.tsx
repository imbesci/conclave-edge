import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import type { Dispatch, SetStateAction, JSX } from "react";
import { AdminField } from "../shared/AdminFields";
import { PROMPT_ROLES, MAX_SYSTEM_PROMPT_CHARS } from "./platform-constants";
import { promptKey } from "./platform-helpers";
import type { PlatformForm, Open } from "./platform-types";

type ModeInstructionsModalProps = {
  may: { models: boolean; safety: boolean; relax: boolean; keys: boolean };
  set: <K extends keyof PlatformForm>(field: K, value: PlatformForm[K]) => void;
  setOpen: Dispatch<SetStateAction<Open | null>>;
  prompt: (typeof PROMPT_ROLES)[number] | undefined;
  promptText: string;
  builtIn: string | undefined;
  done: JSX.Element;
};
export function ModeInstructionsModal({
  may,
  set,
  setOpen,
  prompt,
  promptText,
  builtIn,
  done,
}: ModeInstructionsModalProps) {
  return (
    <Modal
      open={Boolean(prompt)}
      onOpenChange={(v) => !v && setOpen(null)}
      title={`Instructions for ${prompt?.label.toLowerCase() ?? ""}`}
      footer={
        <>
          {may.models && promptText.trim() && (
            <Button variant="outline" onClick={() => prompt && set(promptKey(prompt.id), "")}>
              {prompt?.group === "chat" ? "Clear" : "Use the built-in ones"}
            </Button>
          )}
          {done}
        </>
      }
    >
      {prompt && (
        <>
          <span className="lbl">{prompt.hint} Changes count from the next run.</span>
          {!promptText.trim() && prompt.group !== "chat" && (
            <div className="safe-note !mt-0 whitespace-pre-wrap">
              <strong>In use now: the built-in instructions.</strong>
              {builtIn && (
                <>
                  {"\n"}
                  {builtIn}
                </>
              )}
              {builtIn && may.models && (
                <>
                  {"\n"}
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => set(promptKey(prompt.id), builtIn)}
                  >
                    Start from these
                  </button>
                </>
              )}
            </div>
          )}
          <AdminField
            label="Your own instructions"
            hint={`${promptText.length.toLocaleString()} of ${MAX_SYSTEM_PROMPT_CHARS.toLocaleString()} characters`}
          >
            <textarea
              rows={12}
              className="w-full resize-y"
              disabled={!may.models}
              maxLength={MAX_SYSTEM_PROMPT_CHARS}
              value={promptText}
              onChange={(e) => set(promptKey(prompt.id), e.target.value)}
            />
          </AdminField>
        </>
      )}
    </Modal>
  );
}
