import type { UseComposerKeyDownOptions } from "../composer-types";

export function useComposerKeyDown({ enterToSend, composerDraft, submitMessage }: UseComposerKeyDownOptions) {
  const { suggest, setSuggest, suggestionPicker } = composerDraft;

  const { suggestIdx, setSuggestIdx, suggestItems, applySuggest } = suggestionPicker;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (suggest && suggestItems.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSuggestIdx((i) => (i + 1) % suggestItems.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSuggestIdx((i) => (i - 1 + suggestItems.length) % suggestItems.length);
        return;
      }
      if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
        e.preventDefault();
        applySuggest(suggestItems[suggestIdx] ?? suggestItems[0]!);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setSuggest(null);
        return;
      }
    }
    if (e.nativeEvent.isComposing) return;
    const shouldSend = enterToSend
      ? e.key === "Enter" && !e.shiftKey
      : e.key === "Enter" && (e.metaKey || e.ctrlKey);
    if (shouldSend) {
      e.preventDefault();
      void submitMessage();
    }
  };
  return handleKeyDown;
}
