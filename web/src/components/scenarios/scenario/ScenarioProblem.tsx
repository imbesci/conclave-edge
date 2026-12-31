import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import { AlertTriangle } from "lucide-react";
import { SC_PAGE, SC_INNER, SC_PANEL } from "../shared/scenario-styles";
import type { ScenarioProblemProps } from "./scenario-types";

export function ScenarioProblem({
  scenarioId,
  navigate,
  errorKind,
  errorMsg,
  loadScenario,
}: ScenarioProblemProps) {
  return (
    <div className={SC_PAGE}>
      <div className={SC_INNER}>
        <div className={cn(SC_PANEL, "max-w-[560px] mt-4")}>
          <div className="flex items-center gap-2 mb-2">
            <AlertTriangle size={17} className="text-[var(--alert-ink)]" />
            <strong className="text-[15px]">
              {errorKind === "access" ? "Calculator unavailable" : "Could not load calculator"}
            </strong>
          </div>
          <p className="lbl text-[13.5px] leading-normal mt-0 mb-3.5">
            {errorMsg || "This calculator could not be opened."}
          </p>
          <div className="flex gap-2 flex-wrap">
            <Button variant="accent" onClick={() => navigate({ view: "scenarios" })}>
              All calculators
            </Button>
            {errorKind === "error" && (
              <Button variant="outline" onClick={() => void loadScenario(scenarioId)}>
                Try again
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
