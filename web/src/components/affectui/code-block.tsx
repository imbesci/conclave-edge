import { Check, Copy } from "lucide-react";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { cn } from "@/lib/utils";

export type CodeBlockProps = {
  code: string;
  language?: string;
  filename?: string;
  showLineNumbers?: boolean;
  highlightLines?: number[];
  wrap?: boolean;
  maxHeight?: number | string;
  copyable?: boolean;
  onCopy?: (code: string) => void;
  className?: string;
  style?: CSSProperties;
};

type Kind = "com" | "str" | "kw" | "num" | "lit" | "fn" | "key" | "var";
type Token = [Kind | null, string];
type Lang = "js" | "json" | "bash" | "python";

const ALIASES: Record<string, Lang> = {
  ts: "js",
  tsx: "js",
  typescript: "js",
  js: "js",
  jsx: "js",
  javascript: "js",
  mjs: "js",
  cjs: "js",
  json: "json",
  jsonc: "json",
  bash: "bash",
  sh: "bash",
  shell: "bash",
  zsh: "bash",
  console: "bash",
  python: "python",
  py: "python",
};

const LANG_NAMES: Record<string, string> = {
  ts: "TypeScript",
  typescript: "TypeScript",
  tsx: "TSX",
  js: "JavaScript",
  javascript: "JavaScript",
  jsx: "JSX",
  mjs: "JavaScript",
  cjs: "JavaScript",
  json: "JSON",
  jsonc: "JSON",
  bash: "Bash",
  sh: "Shell",
  shell: "Shell",
  zsh: "Zsh",
  console: "Terminal",
  py: "Python",
  python: "Python",
  sql: "SQL",
  md: "Markdown",
  html: "HTML",
  css: "CSS",
  yaml: "YAML",
  yml: "YAML",
};

export const TOKEN_COLOR: Record<Kind, string> = {
  com: "text-[var(--ui-code-com)] italic",
  str: "text-[var(--ui-code-str)]",
  kw: "text-[var(--ui-code-kw)]",
  num: "text-[var(--ui-code-num)]",
  lit: "text-[var(--ui-code-lit)]",
  fn: "text-[var(--ui-code-fn)]",
  key: "text-[var(--ui-code-key)]",
  var: "text-[var(--ui-code-var)]",
};

const END = "(?![\\s\\S])";
const BLOCK_COMMENT = `\\/\\*[\\s\\S]*?(?:\\*\\/|${END})`;

const RULES: Record<Lang, [Kind, string][]> = {
  js: [
    ["com", `\\/\\/[^\\n]*|${BLOCK_COMMENT}`],
    ["str", `"(?:[^"\\\\\\n]|\\\\.)*"?|'(?:[^'\\\\\\n]|\\\\.)*'?|\`(?:[^\`\\\\]|\\\\[\\s\\S])*\`?`],
    ["num", `\\b0[xXbBoO][\\da-fA-F_]+n?\\b|\\b\\d[\\d_]*(?:\\.\\d+)?(?:[eE][+-]?\\d+)?n?\\b`],
    ["lit", `\\b(?:true|false|null|undefined|NaN|Infinity)\\b`],
    [
      "kw",
      `\\b(?:abstract|as|async|await|break|case|catch|class|const|continue|debugger|declare|default|delete|do|else|enum|export|extends|finally|for|from|function|if|implements|import|in|instanceof|interface|keyof|let|new|of|private|protected|public|readonly|return|satisfies|static|super|switch|this|throw|try|type|typeof|var|void|while|with|yield)\\b`,
    ],
    ["fn", `(?<![\\w$])[A-Za-z_$][\\w$]*(?=\\s*\\()`],
  ],
  json: [
    ["com", `\\/\\/[^\\n]*|${BLOCK_COMMENT}`],
    ["key", `"(?:[^"\\\\\\n]|\\\\.)*"(?=\\s*:)`],
    ["str", `"(?:[^"\\\\\\n]|\\\\.)*"?`],
    ["num", `-?\\b\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?\\b`],
    ["lit", `\\b(?:true|false|null)\\b`],
  ],
  bash: [
    ["com", `(?<![^\\s;|&(])#[^\\n]*`],
    ["str", `"(?:[^"\\\\]|\\\\[\\s\\S])*"?|'[^']*'?`],
    ["var", `\\$\\{[^}\\n]*\\}?|\\$[A-Za-z_]\\w*|\\$[0-9@#?*$!-]`],
    [
      "kw",
      `\\b(?:if|then|else|elif|fi|for|in|do|done|while|until|case|esac|function|return|export|local|readonly|unset|exit)\\b`,
    ],
    ["fn", `(?<=^[ \\t]*|[|;&(][ \\t]*)[A-Za-z_.\\/~][\\w.\\/~+-]*(?![\\w=])`],
  ],
  python: [
    ["com", `#[^\\n]*`],
    [
      "str",
      `(?:\\b[rRbBuUfF]{1,2})?(?:"""[\\s\\S]*?(?:"""|${END})|'''[\\s\\S]*?(?:'''|${END})|"(?:[^"\\\\\\n]|\\\\.)*"?|'(?:[^'\\\\\\n]|\\\\.)*'?)`,
    ],
    ["fn", `@[A-Za-z_][\\w.]*`],
    ["num", `\\b0[xXoObB][\\da-fA-F_]+\\b|\\b\\d[\\d_]*(?:\\.\\d+)?(?:[eE][+-]?\\d+)?j?\\b`],
    ["lit", `\\b(?:True|False|None|self|cls)\\b`],
    [
      "kw",
      `\\b(?:and|as|assert|async|await|break|case|class|continue|def|del|elif|else|except|finally|for|from|global|if|import|in|is|lambda|match|nonlocal|not|or|pass|raise|return|try|while|with|yield)\\b`,
    ],
    ["fn", `\\b[A-Za-z_]\\w*(?=\\s*\\()`],
  ],
};

const compiled = new Map<Lang, { re: RegExp; kinds: Kind[] }>();
export function tokenizeLines(text: string, lang: Lang | null): Token[][] {
  let tokens: Token[];
  if (!lang || !text) {
    tokens = [[null, text]];
  } else {
    let g = compiled.get(lang);
    if (!g) {
      const rules = RULES[lang];
      g = { re: new RegExp(rules.map(([, p]) => `(${p})`).join("|"), "gm"), kinds: rules.map(([k]) => k) };
      compiled.set(lang, g);
    }
    g.re.lastIndex = 0;
    tokens = [];
    let last = 0;
    let m: RegExpExecArray | null;
    while ((m = g.re.exec(text))) {
      if (!m[0]) {
        g.re.lastIndex++;
        continue;
      }
      if (m.index > last) tokens.push([null, text.slice(last, m.index)]);
      const group = m.findIndex((val, i) => i > 0 && val !== undefined);
      tokens.push([g.kinds[group - 1] ?? null, m[0]]);
      last = m.index + m[0].length;
    }
    if (last < text.length) tokens.push([null, text.slice(last)]);
  }
  const lines: Token[][] = [[]];
  for (const [kind, chunk] of tokens) {
    chunk.split("\n").forEach((part, i) => {
      if (i) lines.push([]);
      if (part) lines[lines.length - 1]!.push([kind, part]);
    });
  }
  return lines;
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.cssText = "position:fixed;opacity:0;pointer-events:none";
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }
}

export function CodeBlock({
  code,
  language,
  filename,
  showLineNumbers = false,
  highlightLines,
  wrap = false,
  maxHeight,
  copyable = true,
  onCopy,
  className,
  style,
}: CodeBlockProps) {
  const source = typeof code === "string" ? code : code == null ? "" : String(code);
  const shown = source.replace(/\r\n?/g, "\n").replace(/\n$/, "");
  const lang = language ? (ALIASES[language.toLowerCase()] ?? null) : null;
  const tokenLines = useMemo(() => tokenizeLines(shown, lang), [shown, lang]);
  const marked = highlightLines?.length ? new Set(highlightLines) : null;
  const label = filename || (language ? LANG_NAMES[language.toLowerCase()] || language : "");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 1400);
    return () => window.clearTimeout(t);
  }, [copied]);

  const copy = async () => {
    if (await copyText(source)) {
      setCopied(true);
      onCopy?.(source);
    }
  };

  return (
    <figure
      className={cn(
        "ui-code my-2 overflow-hidden rounded-lg border border-border bg-muted/50 text-[12.5px]",
        className,
      )}
      style={style}
    >
      {(label || copyable) && (
        <figcaption className="flex items-center justify-between gap-2 border-b border-border/70 px-3 py-1.5 text-[11.5px] text-muted-foreground">
          <span className="truncate font-mono" title={label || undefined}>
            {label}
          </span>
          {copyable && (
            <button
              type="button"
              className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
              aria-label={copied ? "Copied" : "Copy code"}
              title={copied ? "Copied" : "Copy code"}
              onClick={() => void copy()}
            >
              {copied ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
            </button>
          )}
        </figcaption>
      )}
      <div
        className="overflow-auto bg-card px-3 py-2.5 font-mono text-[12.5px] leading-relaxed text-foreground"
        style={
          maxHeight ? { maxHeight: typeof maxHeight === "number" ? `${maxHeight}px` : maxHeight } : undefined
        }
      >
        <pre className={cn("m-0", wrap ? "whitespace-pre-wrap break-words" : "whitespace-pre")}>
          <code>
            {tokenLines.map((tokens, idx) => (
              <span key={idx} className={cn("block", marked?.has(idx + 1) && "-mx-3 bg-primary/8 px-3")}>
                {showLineNumbers && (
                  <span className="mr-3 inline-block w-7 select-none text-right text-muted-foreground/60">
                    {idx + 1}
                  </span>
                )}
                {tokens.length === 0
                  ? "\n"
                  : tokens.map(([kind, text], j) =>
                      kind ? (
                        <span key={j} className={TOKEN_COLOR[kind]}>
                          {text}
                        </span>
                      ) : (
                        text
                      ),
                    )}
              </span>
            ))}
          </code>
        </pre>
      </div>
    </figure>
  );
}
