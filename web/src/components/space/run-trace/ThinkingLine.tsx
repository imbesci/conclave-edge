import { ThinkingState } from "@/components/affectui/thinking-state/thinking-state";
import { Markdown } from "@/components/viewers/markdown/Markdown";

export function ThinkingLine({
  text,
  live = false,
  nested = false,
}: {
  text: string;
  live?: boolean;
  nested?: boolean;
}) {
  const isLiveHeader = live && !nested;
  return (
    <div className="reasoning-panel" data-testid="conclave-thinking-line">
      <ThinkingState
        status={isLiveHeader ? "thinking" : "done"}
        title="Thinking"
        doneLabel="Thought process"
        showTimer={false}
        announce={isLiveHeader}
        defaultOpen={false}
        steps={[]}
      >
        <div className="reasoning-body">
          <Markdown content={text} streaming={live} hideIds />
        </div>
      </ThinkingState>
    </div>
  );
}
