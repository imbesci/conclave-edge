import type { Person } from "@/lib/api";
import { cn } from "@/lib/utils";
import {
  useState,
  useEffect,
  useMemo,
  useRef,
  type Dispatch,
  type SetStateAction,
  type RefObject,
} from "react";

type MentionFieldProps = {
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
  rows: number;
  ariaLabel: string;
  onSubmitShortcut: (() => void) | undefined;
  autoFocus: boolean | undefined;
  mention: { start: number; query: string } | null;
  setMention: Dispatch<SetStateAction<{ start: number; query: string } | null>>;
  candidates: Person[];
  idx: number;
  setIdx: Dispatch<SetStateAction<number>>;
  detect: (val: string, cursor: number) => void;
  ref: RefObject<HTMLTextAreaElement | null>;
  apply: (p: Person) => void;
};

function MentionField({
  value,
  onChange,
  placeholder,
  rows,
  ariaLabel,
  onSubmitShortcut,
  autoFocus,
  mention,
  setMention,
  candidates,
  idx,
  setIdx,
  detect,
  ref,
  apply,
}: MentionFieldProps) {
  return (
    <div className="relative">
      {mention && candidates.length > 0 && (
        <div className="review-mention-pop" role="listbox" aria-label="Mention a teammate">
          {candidates.map((p, i) => (
            <button
              key={p.principal_id}
              type="button"
              role="option"
              aria-selected={i === idx}
              className={cn("suggest-item", i === idx && "is-active")}
              onMouseDown={(e) => {
                e.preventDefault();
                apply(p);
              }}
            >
              <span className="suggest-lbl">@{p.principal_id}</span>
              <span className="suggest-det">{p.display_name}</span>
            </button>
          ))}
        </div>
      )}
      <textarea
        ref={ref}
        autoFocus={autoFocus}
        rows={rows}
        className="review-textarea"
        value={value}
        placeholder={placeholder}
        aria-label={ariaLabel}
        onChange={(e) => {
          onChange(e.target.value);
          detect(e.target.value, e.target.selectionStart ?? e.target.value.length);
        }}
        onClick={(e) =>
          detect(e.currentTarget.value, e.currentTarget.selectionStart ?? e.currentTarget.value.length)
        }
        onKeyDown={(e) => {
          if (mention && candidates.length > 0) {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setIdx((i) =>
                e.key === "ArrowDown"
                  ? (i + 1) % candidates.length
                  : (i - 1 + candidates.length) % candidates.length,
              );
              return;
            }
            if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
              e.preventDefault();
              apply(candidates[idx] ?? candidates[0]!);
              return;
            }
            if (e.key === "Escape") {
              e.preventDefault();
              setMention(null);
              return;
            }
          }
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && onSubmitShortcut) {
            e.preventDefault();
            onSubmitShortcut();
          }
        }}
      />
    </div>
  );
}

export function MentionTextarea({
  value,
  onChange,
  people,
  placeholder,
  rows = 2,
  ariaLabel,
  onSubmitShortcut,
  autoFocus,
}: {
  value: string;
  onChange: (next: string) => void;
  people: Person[];
  placeholder: string;
  rows?: number;
  ariaLabel: string;
  onSubmitShortcut?: () => void;
  autoFocus?: boolean;
}) {
  const [mention, setMention] = useState<{ start: number; query: string } | null>(null);
  useEffect(() => {
    if (!value) setMention(null);
  }, [value]);
  const candidates = useMemo(() => {
    if (!mention) return [];
    const q = mention.query.toLowerCase();
    return people
      .filter(
        (p) => !q || p.principal_id.toLowerCase().includes(q) || p.display_name.toLowerCase().includes(q),
      )
      .slice(0, 6);
  }, [mention, people]);
  const [idx, setIdx] = useState(0);
  const detect = (val: string, cursor: number) => {
    const m = /(?:^|\s)@([a-zA-Z0-9._-]*)$/.exec(val.slice(0, cursor));
    if (!m) return setMention(null);
    const query = m[1] ?? "";
    setMention({ start: cursor - query.length - 1, query });
    setIdx(0);
  };
  const ref = useRef<HTMLTextAreaElement>(null);
  const apply = (p: Person) => {
    if (!mention) return;
    const cursor = ref.current?.selectionStart ?? value.length;
    onChange(`${value.slice(0, mention.start)}@${p.principal_id} ${value.slice(cursor)}`);
    setMention(null);
    window.setTimeout(() => {
      const pos = mention.start + p.principal_id.length + 2;
      ref.current?.focus();
      ref.current?.setSelectionRange(pos, pos);
    }, 0);
  };
  return (
    <MentionField
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      rows={rows}
      ariaLabel={ariaLabel}
      onSubmitShortcut={onSubmitShortcut}
      autoFocus={autoFocus}
      mention={mention}
      setMention={setMention}
      candidates={candidates}
      idx={idx}
      setIdx={setIdx}
      detect={detect}
      ref={ref}
      apply={apply}
    />
  );
}
