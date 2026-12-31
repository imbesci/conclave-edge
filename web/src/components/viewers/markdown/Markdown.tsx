import { FileText } from "lucide-react";
import { createContext, useContext, useMemo, useRef } from "react";
import { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

import { hastText, rehypeClaimMarks, rehypeQuoteMarks, type QuoteMark } from "@/lib/citations/text-marks";
import type { CitationTarget } from "@/lib/citations/cite-locate";
import { isFigure } from "@/lib/citations/figures";
import { rehypeCitations } from "@/lib/citations/rehype-citations";
import { cn } from "@/lib/utils";
import { CitePeek } from "../citation/CitePeek";
import {
  ClaimMark,
  VerifiedClaimSpan,
  useClaimRanges,
} from "../../verification/highlight/ClaimHighlightContext";
import { CodeBlock } from "./CodeBlock";
import { extractCiteContextFromButton } from "./extract-cite-context-from-button";
import { Streamdown } from "streamdown";

const NUMERIC_RE = /^\s*[-+$€£(]?[\d,]+(?:\.\d+)?[%xMbBkK)]*\s*$/;

const NO_MARKS: QuoteMark[] = [];

export type SourceRef = {
  n: number;
  label: string;
  open: (context?: string) => void;
  target?: (context?: string) => CitationTarget;
  kind?: "calculation" | "file";
  hidden?: boolean;
};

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
  return (
    <CitePeek target={() => to.target!(ref.current ? extractCiteContextFromButton(ref.current) : undefined)}>
      {button}
    </CitePeek>
  );
}

function CiteRefElement({ node }: { node?: { properties: Record<string, unknown> } }) {
  const refs = useContext(RefsContext);
  const found = ((node?.properties.dataRefs as string[]) ?? [])
    .map((id) => refs?.(id))
    .filter((r): r is SourceRef => Boolean(r) && !r!.hidden);
  const same = (a: SourceRef, b: SourceRef) =>
    a.kind === b.kind && (a.kind === "file" ? a.label === b.label : a.n === b.n);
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

const ID = "[\\w\\-.@+']+";
const APP_PAGE = new RegExp(
  `^/(?:spaces/(?!new(?:[/?]|$))${ID}(?:/(?:messages|notes)/${ID}|/artifacts/${ID}(?:\\?(?:page=\\d+|(?:comment|review)=[\\w-]+))?)?` +
    `|board(?:#wgs?_[A-Za-z0-9]+|/tb_[A-Za-z0-9]+)?|(?:grids|scenarios|diagrams|monitors|inbox|skills|workflows)(?:/${ID})?|pages|a/${ID}|notifications(?:/(?:brief|settings))?)$`,
);
const opensInApp = (href: string) => APP_PAGE.test(href) && !/\/\.{1,2}(?:[/?]|$)/.test(href);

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
    const isBlock = Boolean(match) || text.includes("\n");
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
  hideIds?: boolean;
}) {
  const ranges = useClaimRanges(content);
  const claimSource = ranges.length > 0 ? content : "";
  const rehypePlugins = useMemo(() => {
    if (ranges.length === 0 && marks.length === 0 && !refs && !hideIds) return NO_REHYPE_PLUGINS;
    const plugins: any[] = [];
    if (ranges.length > 0) plugins.push([rehypeClaimMarks, { source: claimSource, ranges }]);
    if (marks.length > 0) plugins.push([rehypeQuoteMarks, { marks }]);
    if (refs || hideIds)
      plugins.push([
        rehypeCitations,
        {
          isSource: (id: string) => !!refs?.(id),
          isPassage: (id: string) => refs?.(id)?.target?.().exact === true,
          hideUnknown: hideIds,
        },
      ]);
    return plugins;
  }, [claimSource, ranges, marks, refs, hideIds]);
  return (
    <RefsContext.Provider value={refs}>
      <div className={cn("md-root", streaming && "md-streaming")}>
        <Streamdown
          mode={streaming ? "streaming" : "static"}
          isAnimating={streaming}
          parseIncompleteMarkdown={streaming}
          linkSafety={{ enabled: false }}
          controls={false}
          remarkPlugins={REMARK_PLUGINS}
          rehypePlugins={rehypePlugins}
          components={MD_COMPONENTS}
        >
          {content || ""}
        </Streamdown>
        {streaming && <span className="stream-caret" aria-hidden="true" />}
      </div>
    </RefsContext.Provider>
  );
}
