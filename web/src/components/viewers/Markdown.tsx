import { useState, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { parseChartSpec } from "@/lib/chart-spec";
import { cn } from "@/lib/utils";
import { InlineChart } from "./InlineChart";
import { MermaidDiagram } from "./MermaidDiagram";
import { MarkClaims } from "../verification/ClaimHighlightContext";

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const lowLang = lang.toLowerCase();
  if (lowLang === "chart" || lowLang === "conclave-chart") {
    const parsed = parseChartSpec(code);
    if (parsed) {
      return (
        <div style={{ margin: "10px 0" }}>
          <InlineChart spec={parsed} compact />
        </div>
      );
    }
  }
  if (lowLang === "mermaid" && code.trim()) {
    return (
      <div style={{ margin: "10px 0" }}>
        <MermaidDiagram code={code} />
      </div>
    );
  }

  const copy = () => {
    void navigator.clipboard?.writeText(code).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <div className="md-code-block">
      <div className="md-code-head">
        <span className="mono" style={{ fontSize: 11 }}>
          {lang || "code"}
        </span>
        <button className="link-btn" type="button" style={{ fontSize: 11 }} onClick={copy}>
          {copied ? "Copied ✓" : "Copy"}
        </button>
      </div>
      <pre>
        <code>{code}</code>
      </pre>
    </div>
  );
}

const NUMERIC_RE = /^\s*[-+$€£(]?[\d,]+(?:\.\d+)?[%xMbBkK)]*\s*$/;

function isNumericChild(children: ReactNode): boolean {
  if (typeof children === "string" || typeof children === "number") {
    return NUMERIC_RE.test(String(children));
  }
  return false;
}

export function Markdown({ content, streaming = false }: { content: string; streaming?: boolean }) {
  return (
    <div className={cn("md-root", streaming && "md-streaming")}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: ({ children }) => <h2 className="md-h1">{children}</h2>,
          h2: ({ children }) => <h3 className="md-h2">{children}</h3>,
          h3: ({ children }) => <h4 className="md-h3">{children}</h4>,
          h4: ({ children }) => <h4 className="md-h3">{children}</h4>,
          p: ({ children }) => <p className="md-p"><MarkClaims>{children}</MarkClaims></p>,
          blockquote: ({ children }) => <blockquote className="md-quote"><MarkClaims>{children}</MarkClaims></blockquote>,
          hr: () => <hr className="md-hr" />,
          ul: ({ children }) => <ul className="md-list">{children}</ul>,
          ol: ({ children }) => <ol className="md-list">{children}</ol>,
          li: ({ children }) => <li><MarkClaims>{children}</MarkClaims></li>,
          a: ({ href, children }) => {
            const safe = href && /^https?:\/\//i.test(href) ? href : undefined;
            if (!safe) return <span>{children}</span>;
            return (
              <a href={safe} target="_blank" rel="noopener noreferrer">
                {children}
              </a>
            );
          },
          table: ({ children }) => (
            <div className="md-table-wrap">
              <table className="md-table">{children}</table>
            </div>
          ),
          th: ({ children, style }) => (
            <th className={style?.textAlign === "right" ? "num" : undefined}><MarkClaims>{children}</MarkClaims></th>
          ),
          td: ({ children, style }) => (
            <td className={style?.textAlign === "right" || isNumericChild(children) ? "num" : undefined}>
              <MarkClaims>{children}</MarkClaims>
            </td>
          ),
          pre: ({ children }) => <>{children}</>,
          code: ({ className, children }) => {
            const match = /language-([^\s]+)/.exec(className || "");
            const raw = String(children ?? "").replace(/\n$/, "");
            const isBlock = Boolean(match) || raw.includes("\n");
            if (!isBlock) {
              return <code className="md-inline-code">{children}</code>;
            }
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
