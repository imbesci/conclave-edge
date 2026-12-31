import { CodeBlock as AffectCodeBlock } from "@/components/affectui/code-block";
import { RenderErrorBoundary } from "@/components/ui/ErrorBoundary";
import { parseChartSpec } from "@/lib/files/chart-spec";
import { useFeature } from "@/lib/account/feature-flags";
import { lazy, Suspense } from "react";
import { MermaidDiagram } from "../mermaid/MermaidDiagram";

const InlineChart = lazy(() => import("../chart/InlineChart").then((m) => ({ default: m.InlineChart })));
export function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const canInlineVisuals = useFeature("inline_visuals");
  const lowLang = lang.toLowerCase();
  if (canInlineVisuals && (lowLang === "chart" || lowLang === "conclave-chart")) {
    const parsed = parseChartSpec(code);
    if (parsed) {
      return (
        <div style={{ margin: "10px 0" }}>
          <RenderErrorBoundary
            resetKey={code}
            fallback={
              <pre className="sandbox-source">
                <code>{code}</code>
              </pre>
            }
          >
            <Suspense
              fallback={
                <div className="lbl" style={{ padding: 12 }}>
                  Loading chart…
                </div>
              }
            >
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
        <RenderErrorBoundary
          resetKey={code}
          fallback={
            <pre className="sandbox-source">
              <code>{code}</code>
            </pre>
          }
        >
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
