import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { cn } from "@/lib/utils";

import {
  formulaPieces,
  type NamedKind,
  prettySigns,
  suggest,
  wordAt,
  type Named,
  type Suggestion,
} from "./formula-text";

export function FormulaChips({
  formula,
  names,
  onOpen,
}: {
  formula: string;
  names: Named[];
  onOpen?: (name: string) => void;
}) {
  const byName = useMemo(() => new Map(names.map((n) => [n.name, n])), [names]);
  if (!formula.trim()) return <span className="text-[var(--muted-text)]">No formula yet</span>;
  return (
    <span className="cb-chips">
      {formulaPieces(formula).map((p, i) => {
        if (!p.name)
          return (
            <span key={i} className={p.fn ? "cb-fn" : undefined}>
              {p.fn || p.fixed ? p.text : prettySigns(p.text)}
            </span>
          );
        const known = byName.get(p.name);
        if (!known)
          return (
            <span key={i} className="cb-chip is-unknown">
              {p.text}
            </span>
          );
        return onOpen ? (
          <button
            key={i}
            type="button"
            className={cn("cb-chip", `is-${known.kind}`)}
            onClick={() => onOpen(known.name)}
          >
            {known.label}
          </button>
        ) : (
          <span key={i} className={cn("cb-chip", `is-${known.kind}`)}>
            {known.label}
          </span>
        );
      })}
    </span>
  );
}

type FormulaInputProps = {
  value: string;
  onChange: (formula: string) => void;
  invalid: boolean | undefined;
  autoFocus: boolean | undefined;
  testId: string | undefined;
  kinds: Map<string, NamedKind>;
  setCaret: Dispatch<SetStateAction<number | null>>;
  setClosed: Dispatch<SetStateAction<boolean>>;
  word: { start: number; word: string } | null;
  options: Suggestion[];
  setPick: Dispatch<SetStateAction<number>>;
  chosen: number;
  box: RefObject<HTMLTextAreaElement | null>;
  accept: (s: Suggestion) => void;
};

function FormulaInput({
  value,
  onChange,
  invalid,
  autoFocus,
  testId,
  kinds,
  setCaret,
  setClosed,
  word,
  options,
  setPick,
  chosen,
  box,
  accept,
}: FormulaInputProps) {
  return (
    <textarea
      ref={box}
      rows={1}
      value={value}
      autoFocus={autoFocus}
      spellCheck={false}
      autoCapitalize="off"
      autoCorrect="off"
      aria-label="Formula"
      aria-invalid={invalid || undefined}
      data-testid={testId}
      placeholder="Type a name or a function, such as gross_return - management_fee"
      onChange={(e) => {
        setClosed(false);
        setPick(0);
        setCaret(e.target.selectionStart);
        onChange(e.target.value.replace(/\n/g, " "));
      }}
      onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
      onBlur={() => setCaret(null)}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !options.length) return e.preventDefault();
        if (!options.length) return;
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          setPick((chosen + (e.key === "ArrowDown" ? 1 : options.length - 1)) % options.length);
        } else if (e.key === "Tab" && word && kinds.has(word.word.toLowerCase())) {
        } else if (e.key === "Enter" || e.key === "Tab") {
          e.preventDefault();
          accept(options[chosen]!);
        } else if (e.key === "Escape") {
          e.stopPropagation();
          setClosed(true);
        }
      }}
    />
  );
}

type FormulaSuggestionsProps = { options: Suggestion[]; chosen: number; accept: (s: Suggestion) => void };

function FormulaSuggestions({ options, chosen, accept }: FormulaSuggestionsProps) {
  return (
    <ul className="cb-suggest" role="listbox" aria-label="Names and functions">
      {options.map((s, i) => (
        <li
          key={s.insert}
          role="option"
          aria-selected={i === chosen}
          className={cn(i === chosen && "on")}
          onMouseDown={(e) => {
            e.preventDefault();
            accept(s);
          }}
        >
          <span className={cn(s.kind === "function" && "font-mono text-[12px]")}>{s.label}</span>
          <span className="text-[var(--muted-text)]">{s.hint}</span>
        </li>
      ))}
    </ul>
  );
}

export function FormulaField({
  value,
  onChange,
  names,
  self,
  invalid,
  autoFocus,
  testId,
}: {
  value: string;
  onChange: (formula: string) => void;
  names: Named[];
  self?: string;
  invalid?: boolean;
  autoFocus?: boolean;
  testId?: string;
}) {
  const others = useMemo(() => names.filter((n) => n.name !== self), [names, self]);
  const kinds = useMemo(() => new Map(others.map((n) => [n.name, n.kind])), [others]);
  const [caret, setCaret] = useState<number | null>(null);
  const [closed, setClosed] = useState(false);
  const word = caret === null || closed ? null : wordAt(value, caret);
  const options = useMemo(() => (word ? suggest(word.word, others) : []), [word?.word, others]);
  const [pick, setPick] = useState(0);
  const chosen = Math.min(pick, options.length - 1);
  const box = useRef<HTMLTextAreaElement>(null);
  const moveCaretTo = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (moveCaretTo.current === null || !box.current) return;
    box.current.setSelectionRange(moveCaretTo.current, moveCaretTo.current);
    moveCaretTo.current = null;
  }, [value]);
  const accept = (s: Suggestion) => {
    if (!word || caret === null) return;
    const at = word.start + s.insert.length;
    moveCaretTo.current = at;
    setCaret(at);
    setPick(0);
    onChange(value.slice(0, word.start) + s.insert + value.slice(caret));
  };
  let at = 0;
  return (
    <div className="relative">
      <div className={cn("cb-formula", invalid && "is-bad")}>
        <div className="cb-formula-ink" aria-hidden="true">
          {formulaPieces(value).map((p, i) => {
            const end = (at += p.text.length);
            if (p.fn)
              return (
                <span key={i} className="cb-fn">
                  {p.text}
                </span>
              );
            if (!p.name) return <span key={i}>{p.text}</span>;
            const kind = kinds.get(p.name);
            if (!kind)
              return end === caret ? (
                <span key={i}>{p.text}</span>
              ) : (
                <mark key={i} className="is-unknown">
                  {p.text}
                </mark>
              );
            return (
              <mark key={i} className={`is-${kind}`}>
                {p.text}
              </mark>
            );
          })}
          {"\u200b"}
        </div>
        <FormulaInput
          value={value}
          onChange={onChange}
          invalid={invalid}
          autoFocus={autoFocus}
          testId={testId}
          kinds={kinds}
          setCaret={setCaret}
          setClosed={setClosed}
          word={word}
          options={options}
          setPick={setPick}
          chosen={chosen}
          box={box}
          accept={accept}
        />
      </div>
      {options.length > 0 && <FormulaSuggestions options={options} chosen={chosen} accept={accept} />}
    </div>
  );
}
