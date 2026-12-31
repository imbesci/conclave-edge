import { Button } from "@/components/ui/Button";
import type { AppRoute } from "@/lib/navigation/route-types";
import { RefreshCw } from "lucide-react";
import { GridShell } from "./GridShell";

export function GridLoadProblem(
  navigate: (route: AppRoute, replace?: boolean) => void,
  error: string | null,
  loadFull: () => Promise<void>,
) {
  return (
    <GridShell>
      <div className="alert-box flex justify-between items-center gap-2.5">
        <span>{error || "Could not load this review grid."}</span>
        <div className="flex gap-1.5">
          <Button size="sm" variant="outline" onClick={() => void loadFull()}>
            <RefreshCw size={12} /> Try again
          </Button>
          <Button size="sm" variant="ghost" onClick={() => navigate({ view: "grids" })}>
            Back
          </Button>
        </div>
      </div>
    </GridShell>
  );
}
