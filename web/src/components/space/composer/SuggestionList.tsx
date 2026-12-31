import { cn } from "@/lib/utils";
import type { SuggestionListProps } from "./composer-types";

export function SuggestionList({ suggestionPicker }: SuggestionListProps) {
  const { suggestIdx, suggestItems, applySuggest } = suggestionPicker;

  return (
    <div className="suggest-pop" role="listbox" aria-label="Suggestions">
      {suggestItems.map((item, idx) => (
        <button
          key={item.key}
          type="button"
          role="option"
          aria-selected={idx === suggestIdx}
          className={cn("suggest-item", idx === suggestIdx && "is-active")}
          onMouseDown={(e) => {
            e.preventDefault();
            applySuggest(item);
          }}
        >
          <span className="suggest-lbl">{item.label}</span>
          <span className="suggest-det">{item.detail}</span>
        </button>
      ))}
    </div>
  );
}
