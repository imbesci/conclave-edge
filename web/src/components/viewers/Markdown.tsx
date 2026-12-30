import { FileText } from "lucide-react";
import { createContext, lazy, Suspense, useContext, useMemo, useRef } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

import { CodeBlock as AffectCodeBlock } from "@/components/affectui/code-block";
import { useFeature } from "@/lib/feature-flags";
import { hastText, rehypeClaimMarks, rehypeQuoteMarks, type QuoteMark } from "@/lib/text-marks";
import { parseChartSpec } from "@/lib/chart-spec";
import type { CitationTarget } from "@/lib/cite-locate";
import { isFigure, rehypeCitations } from "@/lib/citations";
import { cn } from "@/lib/utils";
import { CitePeek } from "./CitePeek";
import { MermaidDiagram } from "./MermaidDiagram";
import { RenderErrorBoundary } from "../ui/ErrorBoundary";
import { ClaimMark, VerifiedClaimSpan, useClaimRanges } from "../verification/ClaimHighlightContext";

const InlineChart = lazy(() => import("./InlineChart").then((m) => ({ default: m.InlineChart })));

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const canInlineVisuals = useFeature("inline_visuals");
  const lowLang = lang.toLowerCase();
  if (canInlineVisuals && (lowLang === "chart" || lowLang === "conclave-chart")) {
    const parsed = parseChartSpec(code);
    if (parsed) {
      return (
        <div style={{ margin: "10px 0" }}>
          <RenderErrorBoundary resetKey={code} fallback={<pre className="sandbox-source"><code>{code}</code></pre>}>
            <Suspense fallback={<div className="lbl" style={{ padding: 12 }}>Loading chart…</div>}>
              <InlineChart spec={parsed} compact />
            </Suspense>
          </RenderErrorBoundary>
        </div>
      );
    }
  }
  if (canInlineVisuals && lowLang === "mermaid" && code.trim()) {
    return (
      <div style={{ margin: "10px 0" }}>
        <RenderErrorBoundary resetKey={code} fallback={<pre className="sandbox-source"><code>{code}</code></pre>}>
          <MermaidDiagram code={code} />
        </RenderErrorBoundary>
      </div>
    );
  }

  const lineCount = code.split("\n").length;
  return (
    <div style={{ margin: "10px 0" }}>
      <AffectCodeBlock
        code={code}
        language={lang || "text"}
        showLineNumbers={lineCount > 2}
        maxHeight={420}
      />
    </div>
  );
}

const NUMERIC_RE = /^\s*[-+$€£(]?[\d,]+(?:\.\d+)?[%xMbBkK)]*\s*$/;

const NO_MARKS: QuoteMark[] = [];

/** What an id in the answer stands for: its number in the list under the answer, its name, and how to open it. */
export type SourceRef = {
  n: number;
  label: string;
  /** `context` is the statement the number stands behind. */
  open: (context?: string) => void;
  /** What to look up when somebody points at the number. */
  target?: (context?: string) => CitationTarget;
  /** `calculation`: a calculator run, numbered on its own (ƒ1, ƒ2) beside the sources (1, 2). `file`: a file the agent made. */
  kind?: "calculation" | "file";
  /** The reader turned source numbers off: the id is left out and nothing takes its place. */
  hidden?: boolean;
};

const CITE_ABBREVS = new Set([
  "u.s", "u.k", "e.u", "u.s.a", "inc", "corp", "ltd", "llc", "co", "vs", "v",
  "e.g", "i.e", "etc", "mr", "mrs", "ms", "dr", "prof", "sr", "jr", "no", "nos",
  "fig", "figs", "est", "approx", "jan", "feb", "mar", "apr", "jun", "jul", "aug",
  "sep", "sept", "oct", "nov", "dec", "st", "ave", "dept", "rev", "fy", "q1",
  "q2", "q3", "q4", "pp", "p", "al", "vol", "sec", "ch",
]);

function isAbbrevBeforeDot(text: string, dotIdx: number): boolean {
  let start = dotIdx;
  while (start > 0 && /[A-Za-z0-9.]/.test(text[start - 1]!)) start--;
  const token = text.slice(start, dotIdx).toLowerCase();
  if (!token) return false;
  if (CITE_ABBREVS.has(token)) return true;
  if (/^[a-z]$/.test(token)) return true;
  if (/^[a-z](?:\.[a-z])+$/.test(token)) return true;
  return false;
}

function findSentenceBreakPositions(text: string): number[] {
  const breaks: number[] = [];
  const n = text.length;
  let i = 0;
  while (i < n) {
    const ch = text[i]!;
    if (ch === "." || ch === "!" || ch === "?") {
      const punctStart = i;
      while (i < n && (text[i] === "." || text[i] === "!" || text[i] === "?")) i++;
      const punctLen = i - punctStart;
      while (i < n && (text[i] === '"' || text[i] === "'" || text[i] === ")" || text[i] === "]" || text[i] === "”" || text[i] === "’")) i++;
      if (i < n && !/\s/.test(text[i]!)) continue;
      let nextIdx = i;
      while (nextIdx < n && /\s/.test(text[nextIdx]!)) nextIdx++;
      if (ch === "." && punctLen === 1) {
        if (isAbbrevBeforeDot(text, punctStart)) continue;
        if (nextIdx < n && /[a-z]/.test(text[nextIdx]!)) continue;
      }
      breaks.push(nextIdx);
      continue;
    }
    i++;
  }
  return breaks;
}

/** Extract the exact sentence/clause (and table row/column headers) belonging to a clicked citation badge. */
export function extractCiteContextFromButton(btn: HTMLElement): string | undefined {
  const block = btn.closest("p, li, td, th, h1, h2, h3, h4, blockquote");
  if (!block) return undefined;

  type Tok = { kind: "text"; value: string } | { kind: "ref"; el: HTMLElement };
  const tokens: Tok[] = [];
  const walkDom = (node: globalThis.Node) => {
    if (node.nodeType === 3) {
      const value = node.textContent ?? "";
      if (value) tokens.push({ kind: "text", value });
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as HTMLElement;
    if (el.classList.contains("md-ref")) {
      tokens.push({ kind: "ref", el });
      return;
    }
    if (el.tagName === "UL" || el.tagName === "OL") return;
    for (const child of el.childNodes) walkDom(child);
  };
  walkDom(block);

  const btnIdx = tokens.findIndex((t) => t.kind === "ref" && t.el === btn);
  if (btnIdx < 0) return undefined;

  // Walk backwards: share the preceding sentence across adjacent badge groups ([1] [2]),
  // but stop if we cross an earlier citation that belonged to a prior clause/sentence.
  const beforeParts: string[] = [];
  let hasSubstantiveBefore = false;
  for (let i = btnIdx - 1; i >= 0; i--) {
    const tok = tokens[i]!;
    if (tok.kind === "ref") {
      if (hasSubstantiveBefore) break;
      continue;
    }
    beforeParts.unshift(tok.value);
    if (/[A-Za-z0-9]{2,}/.test(tok.value)) hasSubstantiveBefore = true;
  }

  let before = beforeParts.join("").replace(/\s+/g, " ").trim();
  // Strip any leading punctuation left over right after a prior citation (e.g. ". Y" -> "Y").
  before = before.replace(/^[.,;:)\]]+\s*/, "");
  if (before) {
    // Take only the last sentence in `before` (ignoring a terminal period right at the end).
    const probe = before.replace(/[.!?]+["')\]]*$/, "");
    const breaks = findSentenceBreakPositions(probe).filter((pos) => pos > 0 && pos < probe.length);
    if (breaks.length > 0) {
      before = before.slice(breaks[breaks.length - 1]!).trim();
    }
    if (before.length > 260) {
      const tail = before.slice(-260);
      const ws = tail.indexOf(" ");
      before = (ws > 0 && ws < 40 ? tail.slice(ws + 1) : tail).trim();
    }
  }

  // Walk forwards: skip adjacent badges, then capture continuation up to the sentence boundary or next citation.
  const afterParts: string[] = [];
  let hasSubstantiveAfter = false;
  for (let i = btnIdx + 1; i < tokens.length; i++) {
    const tok = tokens[i]!;
    if (tok.kind === "ref") {
      if (hasSubstantiveAfter) break;
      continue;
    }
    afterParts.push(tok.value);
    if (/[A-Za-z0-9]{2,}/.test(tok.value)) hasSubstantiveAfter = true;
  }
  const afterRaw = afterParts.join("").replace(/\s+/g, " ").trim();
  const beforeEndsSentence = /[.!?]["')\]]*$/.test(before);
  const afterStartsTerminal = /^[.!?]/.test(afterRaw);

  let ctx = before;
  if (afterRaw && ((!beforeEndsSentence && !afterStartsTerminal) || ctx.length < 24)) {
    const cleanedAfter = afterStartsTerminal ? afterRaw.replace(/^[.!?]+\s*/, "") : afterRaw;
    if (cleanedAfter && (!afterStartsTerminal || ctx.length < 16)) {
      const breaks = findSentenceBreakPositions(cleanedAfter);
      const firstSentence = (breaks.length > 0 ? cleanedAfter.slice(0, breaks[0]!) : cleanedAfter).trim();
      if (firstSentence) {
        const joiner = /^[.,;:!?)\]]/.test(firstSentence) ? "" : " ";
        ctx = `${ctx}${ctx ? joiner : ""}${firstSentence}`.trim();
      }
    }
  }

  // For table cells, prepend the row header and column header so numeric cells have full semantic context.
  if (block.tagName === "TD") {
    const row = block.closest("tr");
    const table = block.closest("table");
    const headers: string[] = [];
    if (row) {
      const cells = Array.from(row.cells);
      const colIdx = cells.indexOf(block as HTMLTableCellElement);
      const firstCell = cells[0];
      // A cell of its own for the sources says nothing itself: what they support is the rest of the row.
      if (!/[A-Za-z0-9]{2,}/.test(ctx)) {
        ctx = cells
          .filter((c) => c !== block)
          .map((c) => (c.textContent ?? "").replace(/\s+/g, " ").trim())
          .filter(Boolean)
          .join(" · ");
      } else if (firstCell && firstCell !== block) {
        const rowHdr = (firstCell.textContent ?? "").replace(/\s+/g, " ").trim();
        if (rowHdr) headers.push(rowHdr);
      }
      if (table && colIdx >= 0) {
        const headerRow =
          table.querySelector<HTMLTableRowElement>("thead tr") ??
          table.querySelector<HTMLTableRowElement>("tr");
        const colCell = headerRow && headerRow !== row ? headerRow.cells[colIdx] : undefined;
        const colHdr = (colCell?.textContent ?? "").replace(/\s+/g, " ").trim();
        if (colHdr && !headers.includes(colHdr)) headers.push(colHdr);
      }
    }
    if (headers.length > 0) {
      ctx = `${headers.join(" · ")}: ${ctx}`.trim();
    }
  }

  if (ctx.length > 320) ctx = ctx.slice(0, 320).trim();
  return ctx || undefined;
}

const RefsContext = createContext<((id: string) => SourceRef | null) | undefined>(undefined);

const REF_NAME = { source: "Source", calculation: "Calculation", file: "File" };

function RefButton({ to }: { to: SourceRef }) {
  const kind = to.kind ?? "source";
  const ref = useRef<HTMLButtonElement>(null);
  const button = (
    <button
      ref={ref}
      type="button"
      className={cn("md-ref", kind === "file" && "is-file")}
      data-cite={kind === "source" ? to.n : undefined}
      title={to.target ? undefined : to.label}
      aria-label={`${REF_NAME[kind]}${kind === "file" ? "" : ` ${to.n}`}: ${to.label}`}
      onClick={(e) => {
        e.stopPropagation();
        to.open(extractCiteContextFromButton(e.currentTarget));
      }}
    >
      {kind === "file" ? <FileText size={10} aria-hidden /> : `${kind === "calculation" ? "ƒ" : ""}${to.n}`}
    </button>
  );
  if (!to.target) return button;
  return <CitePeek target={() => to.target!(ref.current ? extractCiteContextFromButton(ref.current) : undefined)}>{button}</CitePeek>;
}

function CiteRefElement({ node }: { node?: { properties: Record<string, unknown> } }) {
  const refs = useContext(RefsContext);
  const found = ((node?.properties.dataRefs as string[]) ?? [])
    .map((id) => refs?.(id))
    .filter((r): r is SourceRef => Boolean(r) && !r!.hidden);
  const same = (a: SourceRef, b: SourceRef) => a.kind === b.kind && (a.kind === "file" ? a.label === b.label : a.n === b.n);
  const tail = node?.properties.dataTail as string | undefined;
  if (!found.length) return tail ?? null;
  const buttons = found
    .filter((r, i) => found.findIndex((o) => same(o, r)) === i)
    .map((r) => <RefButton key={`${r.kind ?? ""}${r.kind === "file" ? r.label : r.n}`} to={r} />);
  if (!tail) return <>{buttons}</>;
  return (
    <>
      {buttons.slice(0, -1)}
      <span className="md-ref-end">
        {buttons.at(-1)}
        {tail}
      </span>
    </>
  );
}

/** Pages of Conclave that an answer may link to: ones that show something. Admin pages, sign-ins and new things are left out,
 * because the words of an answer can come from a document. */
const ID = "[\\w\\-.@+']+"; // a person's own room is named after how they sign in, such as personal_kim.lee
const APP_PAGE = new RegExp(
  `^/(?:spaces/(?!new(?:[/?]|$))${ID}(?:/(?:messages|notes)/${ID}|/artifacts/${ID}(?:\\?(?:page=\\d+|(?:comment|review)=[\\w-]+))?)?` +
    `|board(?:#wgs?_[A-Za-z0-9]+|/tb_[A-Za-z0-9]+)?|(?:grids|scenarios|diagrams|monitors|inbox|skills|workflows)(?:/${ID})?|pages|a/${ID}|notifications(?:/(?:brief|settings))?)$`,
);
const opensInApp = (href: string) => APP_PAGE.test(href) && !/\/\.{1,2}(?:[/?]|$)/.test(href);

/** Hoisted to module scope so React never remounts markdown subtrees when parent state changes. */
const MD_COMPONENTS = {
  "cite-ref": CiteRefElement,
  h1: ({ children }: { children?: React.ReactNode }) => <h2 className="md-h1">{children}</h2>,
  h2: ({ children }: { children?: React.ReactNode }) => <h3 className="md-h2">{children}</h3>,
  h3: ({ children }: { children?: React.ReactNode }) => <h4 className="md-h3">{children}</h4>,
  h4: ({ children }: { children?: React.ReactNode }) => <h4 className="md-h3">{children}</h4>,
  p: ({ children }: { children?: React.ReactNode }) => <p className="md-p">{children}</p>,
  blockquote: ({ children }: { children?: React.ReactNode }) => (
    <blockquote className="md-quote">{children}</blockquote>
  ),
  hr: () => <hr className="md-hr" />,
  ul: ({ children }: { children?: React.ReactNode }) => <ul className="md-list">{children}</ul>,
  ol: ({ children }: { children?: React.ReactNode }) => <ol className="md-list">{children}</ol>,
  li: ({ children }: { children?: React.ReactNode }) => <li>{children}</li>,
  a: ({ href, children }: { href?: string; children?: React.ReactNode }) => {
    if (href && opensInApp(href)) {
      return (
        <a
          href={href}
          onClick={(e) => {
            if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            window.history.pushState(null, "", href);
            window.dispatchEvent(new PopStateEvent("popstate"));
          }}
        >
          {children}
        </a>
      );
    }
    const safe = href && /^https?:\/\//i.test(href) ? href : undefined;
    if (!safe) return <span>{children}</span>;
    return (
      <a href={safe} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    );
  },
  // Never load a picture an answer points at: that would tell an outside server what the model read, and who read it.
  img: ({ alt }: { alt?: string }) => (alt ? <span>{alt}</span> : null),
  table: ({ children }: { children?: React.ReactNode }) => (
    <div className="md-table-wrap">
      <table className="md-table">{children}</table>
    </div>
  ),
  th: ({ children, style }: { children?: React.ReactNode; style?: React.CSSProperties }) => (
    <th className={style?.textAlign === "right" ? "num" : undefined}>{children}</th>
  ),
  td: ({
    children,
    style,
    node,
  }: {
    children?: React.ReactNode;
    style?: React.CSSProperties;
    node?: any;
  }) => (
    <td className={style?.textAlign === "right" || NUMERIC_RE.test(hastText(node)) ? "num" : undefined}>
      {children}
    </td>
  ),
  mark: ({ children, node, ...rest }: { children?: React.ReactNode; node?: any } & Record<string, any>) =>
    node?.properties.dataClaim ? (
      <ClaimMark n={Number(node.properties.dataClaim)} isFirst={node.properties.dataClaimFirst === "1"}>
        {children}
      </ClaimMark>
    ) : (
      <mark {...rest}>{children}</mark>
    ),
  span: ({ children, node, ...rest }: { children?: React.ReactNode; node?: any } & Record<string, any>) =>
    node?.properties.dataClaimPass ? (
      <VerifiedClaimSpan
        n={Number(node.properties.dataClaimPass)}
        isFirst={node.properties.dataClaimFirst === "1"}
      >
        {children}
      </VerifiedClaimSpan>
    ) : (
      <span {...rest}>{children}</span>
    ),
  pre: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
  code: ({ className, children, node }: { className?: string; children?: React.ReactNode; node?: any }) => {
    const match = /language-([^\s]+)/.exec(className || "");
    const text = hastText(node);
    const isBlock = Boolean(match) || text.includes("\n"); // a fenced block always ends in a line break
    if (!isBlock && isFigure(text)) return <span>{children}</span>;
    if (!isBlock) {
      return <code className="md-inline-code">{children}</code>;
    }
    const raw = text.replace(/\n$/, "");
    return <CodeBlock lang={match?.[1] ?? ""} code={raw} />;
  },
} as Components;

const REMARK_PLUGINS = [remarkGfm];
const NO_REHYPE_PLUGINS: any[] = [];

export function Markdown({
  content,
  streaming = false,
  marks = NO_MARKS,
  refs,
  hideIds = false,
}: {
  content: string;
  streaming?: boolean;
  marks?: QuoteMark[];
  refs?: (id: string) => SourceRef | null;
  /** The text is an agent's, and what its source ids stand for isn't known (yet): leave them out. */
  hideIds?: boolean;
}) {
  const ranges = useClaimRanges(content);
  // Only bind `content` into rehype plugins when there are actual verified/flagged claim ranges,
  // avoiding unified/rehype pipeline reconstruction on every single streaming token.
  const claimSource = ranges.length > 0 ? content : "";
  const rehypePlugins = useMemo(() => {
    if (ranges.length === 0 && marks.length === 0 && !refs && !hideIds) return NO_REHYPE_PLUGINS;
    const plugins: any[] = [];
    if (ranges.length > 0) plugins.push([rehypeClaimMarks, { source: claimSource, ranges }]);
    if (marks.length > 0) plugins.push([rehypeQuoteMarks, { marks }]);
    if (refs || hideIds) plugins.push([rehypeCitations, { isSource: (id: string) => !!refs?.(id), isPassage: (id: string) => refs?.(id)?.target?.().exact === true, hideUnknown: hideIds }]);
    return plugins;
  }, [claimSource, ranges, marks, refs, hideIds]);
  return (
    <RefsContext.Provider value={refs}>
      <div className={cn("md-root", streaming && "md-streaming")}>
        <ReactMarkdown
          remarkPlugins={REMARK_PLUGINS}
          rehypePlugins={rehypePlugins}
          components={MD_COMPONENTS}
        >
          {content || ""}
        </ReactMarkdown>
        {streaming && <span className="stream-caret" aria-hidden="true" />}
      </div>
    </RefsContext.Provider>
  );
}
