import { Markdown } from "@/components/viewers/markdown/Markdown";
import { MermaidDiagram } from "@/components/viewers/mermaid/MermaidDiagram";
import { SandboxedArtifactFrame } from "@/components/viewers/artifact/SandboxedArtifactFrame";
import { cn } from "@/lib/utils";
import { Bold, Code, Heading2, Italic, Link2, List, Table } from "lucide-react";
import type { Dispatch, SetStateAction, RefObject } from "react";

export const FMT_BTN_CLS =
  "inline-flex h-[26px] cursor-pointer items-center justify-center gap-1 rounded-[5px] border border-transparent bg-transparent px-[7px] text-[12px] text-[var(--text)] hover:border-[var(--line)] hover:bg-[var(--panel)]";
export const MD_TOOLS: {
  label: string;
  Icon: typeof Bold;
  before: string;
  after: string;
  fallback: string;
}[] = [
  { label: "Heading", Icon: Heading2, before: "## ", after: "", fallback: "Section heading" },
  { label: "Bold", Icon: Bold, before: "**", after: "**", fallback: "bold text" },
  { label: "Italic", Icon: Italic, before: "*", after: "*", fallback: "italic text" },
  { label: "List", Icon: List, before: "\n- ", after: "", fallback: "List item" },
  { label: "Code", Icon: Code, before: "`", after: "`", fallback: "code" },
  { label: "Link", Icon: Link2, before: "[", after: "](https://)", fallback: "link text" },
  {
    label: "Table",
    Icon: Table,
    before: "\n| Column A | Column B |\n| --- | --- |\n| ",
    after: " | Value |\n",
    fallback: "Item",
  },
];
type MarkdownToolbarProps = {
  mode: string;
  content: string;
  setContent: Dispatch<SetStateAction<string>>;
  title: string;
  textAreaRef: RefObject<HTMLTextAreaElement | null>;
  wrapSelection: (before: string, after?: string, fallback?: string) => void;
  view: "split" | "preview" | "write";
};
export function MarkdownToolbar({
  mode,
  content,
  setContent,
  title,
  textAreaRef,
  wrapSelection,
  view,
}: MarkdownToolbarProps) {
  return (
    <>
      {mode === "markdown" && view !== "preview" && (
        <div
          className="flex flex-wrap items-center gap-1 border-b border-[var(--line)] bg-[var(--card)] px-3 py-1.5"
          role="toolbar"
          aria-label="Markdown formatting"
        >
          {MD_TOOLS.map(({ label, Icon, before, after, fallback }) => (
            <button
              key={label}
              type="button"
              className={FMT_BTN_CLS}
              title={label}
              onClick={() => wrapSelection(before, after, fallback)}
            >
              <Icon size={13} />
              {label}
            </button>
          ))}
        </div>
      )}

      <div
        className={cn(
          "grid flex-1 min-h-0",
          view === "split" ? "grid-cols-2 max-sm:grid-cols-1" : "grid-cols-1",
        )}
      >
        {view !== "preview" && (
          <div className="flex min-h-0 flex-col overflow-auto">
            <textarea
              ref={textAreaRef}
              className="min-h-[320px] w-full flex-1 resize-none border-0 bg-[var(--card)] px-3.5 py-3 font-mono text-[12.5px] leading-[1.55] text-[var(--text)] outline-none box-border"
              value={content}
              onChange={(e) => setContent(e.target.value)}
              aria-label="Document source editor"
              spellCheck={mode === "markdown" || mode === "text"}
            />
          </div>
        )}
        {view !== "write" && (
          <div
            className={cn(
              "flex min-h-0 flex-col overflow-auto",
              view === "split" && "border-l border-[var(--line)] max-sm:border-l-0 max-sm:border-t",
              mode === "html" || mode === "svg" ? "p-2.5" : "p-4",
            )}
          >
            {mode === "markdown" ? (
              <Markdown content={content} />
            ) : mode === "html" || mode === "svg" ? (
              <SandboxedArtifactFrame
                content={content}
                mode={mode === "svg" ? "svg" : "html"}
                title={title}
              />
            ) : mode === "mermaid" ? (
              <MermaidDiagram code={content} />
            ) : (
              <pre className="mono m-0">{content}</pre>
            )}
          </div>
        )}
      </div>
    </>
  );
}
