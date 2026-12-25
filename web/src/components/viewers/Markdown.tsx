import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

import { CodeBlock as AffectCodeBlock } from "@/components/affectui/code-block";
import { useFeature } from "@/lib/feature-flags";
import { hastText, rehypeClaimMarks, rehypeQuoteMarks, type QuoteMark } from "@/lib/text-marks";
import { parseChartSpec } from "@/lib/chart-spec";
import { isFigure, rehypeCitations } from "@/lib/citations";
import { cn } from "@/lib/utils";
import { InlineChart } from "./InlineChart";
import { MermaidDiagram } from "./MermaidDiagram";
import { RenderErrorBoundary } from "../ui/ErrorBoundary";
import { ClaimMark, useClaimRanges } from "../verification/ClaimHighlightContext";

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const canInlineVisuals = useFeature("inline_visuals");
  const lowLang = lang.toLowerCase();
  if (canInlineVisuals && (lowLang === "chart" || lowLang === "conclave-chart")) {
    const parsed = parseChartSpec(code);
    if (parsed) {
      return (
        <div style={{ margin: "10px 0" }}>
          <RenderErrorBoundary resetKey={code} fallback={<pre className="sandbox-source"><code>{code}</code></pre>}>
            <InlineChart spec={parsed} compact />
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

/** The source an id in the answer stands for: its number in the list under the answer, its name, and how to open it. */
export type SourceRef = { n: number; label: string; open: (context?: string) => void };

function extractCiteContextFromButton(btn: HTMLElement): string | undefined {
  const block = btn.closest("p, li, td, th, h1, h2, h3, h4, blockquote");
  if (!block) return undefined;
  let before = "";
  let after = "";
  let seen = false;
  const walkDom = (node: globalThis.Node) => {
    if (node === btn) {
      seen = true;
      return;
    }
    if (node.nodeType === 3) {
      if (seen) after += node.textContent ?? "";
      else before += node.textContent ?? "";
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as HTMLElement;
    if (el.classList.contains("md-ref") || el.tagName === "UL" || el.tagName === "OL") return;
    for (const child of el.childNodes) walkDom(child);
  };
  walkDom(block);
  let ctx = before.replace(/\s+/g, " ").trim();
  if (ctx.length > 260) {
    const tail = ctx.slice(-260);
    const brk = tail.search(/[.!?]\s+[A-Z0-9$]/);
    ctx = brk >= 0 && brk < 180 ? tail.slice(brk + 2).trim() : tail.trim();
  }
  if (ctx.length < 24) {
    const rest = after.replace(/\s+/g, " ").trim().slice(0, 140);
    if (rest) ctx = `${ctx} ${rest}`.trim();
  }
  return ctx || undefined;
}

export function Markdown({
  content,
  streaming = false,
  marks = NO_MARKS,
  refs,
}: {
  content: string;
  streaming?: boolean;
  marks?: QuoteMark[];
  refs?: (id: string) => SourceRef | null;
}) {
  const ranges = useClaimRanges(content);
  // Not a real HTML tag, so it isn't in react-markdown's component types.
  const citeRef = {
    "cite-ref": ({ node }: { node?: { properties: Record<string, unknown> } }) => {
      const found = (node?.properties.dataRefs as string[]).map((id) => refs?.(id)).filter((r) => !!r);
      return found
        .filter((r, i) => found.findIndex((o) => o.n === r.n) === i)
        .map((r) => (
          <button
            key={r.n}
            type="button"
            className="md-ref"
            data-cite={r.n}
            title={r.label}
            aria-label={`Source ${r.n}: ${r.label}`}
            onClick={(e) => r.open(extractCiteContextFromButton(e.currentTarget))}
          >
            {r.n}
          </button>
        ));
    },
  } as Components;
  return (
    <div className={cn("md-root", streaming && "md-streaming")}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[[rehypeClaimMarks, { source: content, ranges }], [rehypeQuoteMarks, { marks }], [rehypeCitations, { isSource: refs && ((id: string) => !!refs(id)) }]]}
        components={{
          ...citeRef,
          h1: ({ children }) => <h2 className="md-h1">{children}</h2>,
          h2: ({ children }) => <h3 className="md-h2">{children}</h3>,
          h3: ({ children }) => <h4 className="md-h3">{children}</h4>,
          h4: ({ children }) => <h4 className="md-h3">{children}</h4>,
          p: ({ children }) => <p className="md-p">{children}</p>,
          blockquote: ({ children }) => <blockquote className="md-quote">{children}</blockquote>,
          hr: () => <hr className="md-hr" />,
          ul: ({ children }) => <ul className="md-list">{children}</ul>,
          ol: ({ children }) => <ol className="md-list">{children}</ol>,
          li: ({ children }) => <li>{children}</li>,
          a: ({ href, children }) => {
            const safe = href && /^https?:\/\//i.test(href) ? href : undefined;
            if (!safe) return <span>{children}</span>;
            return (
              <a href={safe} target="_blank" rel="noopener noreferrer">
                {children}
              </a>
            );
          },
          // Never load a picture an answer points at: that would tell an outside server what the model read, and who read it.
          img: ({ alt }) => (alt ? <span>{alt}</span> : null),
          table: ({ children }) => (
            <div className="md-table-wrap">
              <table className="md-table">{children}</table>
            </div>
          ),
          th: ({ children, style }) => (
            <th className={style?.textAlign === "right" ? "num" : undefined}>{children}</th>
          ),
          td: ({ children, style, node }) => (
            <td className={style?.textAlign === "right" || NUMERIC_RE.test(hastText(node)) ? "num" : undefined}>
              {children}
            </td>
          ),
          mark: ({ children, node, ...rest }) =>
            node?.properties.dataClaim ? <ClaimMark n={Number(node.properties.dataClaim)}>{children}</ClaimMark> : <mark {...rest}>{children}</mark>,
          pre: ({ children }) => <>{children}</>,
          code: ({ className, children, node }) => {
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
        }}
      >
        {content || ""}
      </ReactMarkdown>
      {streaming && <span className="stream-caret" aria-hidden="true" />}
    </div>
  );
}
