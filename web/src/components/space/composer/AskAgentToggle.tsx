import type { AskAgentToggleProps } from "./composer-types";

export function AskAgentToggle({
  draft,
  setDraft,
  textareaRef,
  signalTyping,
  detectSuggest,
  willAskAgent,
  handleKeyDown,
  placeholder,
}: AskAgentToggleProps) {
  return (
    <textarea
      id="msg"
      ref={textareaRef}
      rows={1}
      value={draft}
      placeholder={placeholder}
      aria-label={willAskAgent ? "Ask the agent" : "Message teammates"}
      onChange={(e) => {
        const val = e.target.value;
        setDraft(val);
        detectSuggest(val, e.target.selectionStart ?? val.length);
        signalTyping(val.trim().length > 0);
      }}
      onClick={(e) =>
        detectSuggest(e.currentTarget.value, e.currentTarget.selectionStart ?? e.currentTarget.value.length)
      }
      onKeyDown={handleKeyDown}
    />
  );
}
