import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { tokenizeLines, TOKEN_COLOR } from "../code-block";

function formatPayload(val: unknown): string {
  if (typeof val === "string") {
    try {
      return JSON.stringify(JSON.parse(val), null, 2);
    } catch {
      return val;
    }
  }
  try {
    return JSON.stringify(val, null, 2);
  } catch {
    return String(val);
  }
}
export function PayloadSection({
  title,
  value,
  maxHeight,
}: {
  title: string;
  value: unknown;
  maxHeight: number;
}) {
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const text = formatPayload(value);
  const long = text.length > 800 || text.split("\n").length > 14;
  const trimmed = text.trimStart();
  const isJson = trimmed.startsWith("{") || trimmed.startsWith("[");
  const lines = isJson ? tokenizeLines(text, "json") : null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    } catch {}
  };

  return (
    <div className="border-t border-border/60 px-3 py-2 first:border-t-0">
      <div className="mb-1 flex items-center justify-between text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        <span>{title}</span>
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] hover:bg-accent hover:text-foreground"
          onClick={() => void copy()}
        >
          {copied ? <Check size={11} /> : <Copy size={11} />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre
        className="m-0 overflow-auto rounded bg-muted/50 p-2 font-mono text-[11.5px] leading-relaxed text-foreground whitespace-pre-wrap break-words"
        style={!expanded ? { maxHeight: `${maxHeight}px` } : undefined}
      >
        {lines
          ? lines.map((tokens, i) => (
              <span key={i} className="block">
                {tokens.length === 0
                  ? "\n"
                  : tokens.map(([kind, part], j) =>
                      kind ? (
                        <span key={j} className={TOKEN_COLOR[kind]}>
                          {part}
                        </span>
                      ) : (
                        part
                      ),
                    )}
              </span>
            ))
          : text}
      </pre>
      {long && (
        <button
          type="button"
          className="mt-1 text-[11px] font-medium text-muted-foreground hover:text-foreground"
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? "Show less" : "Show all"}
        </button>
      )}
    </div>
  );
}
