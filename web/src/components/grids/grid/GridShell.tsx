import { Button } from "@/components/ui/Button";
import { AlertTriangle, ArrowLeft } from "lucide-react";
import type { GridAccessLostProps } from "./grid-types";

export function GridShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="grids-page h-full flex flex-col min-h-0 overflow-hidden bg-[var(--bg)]">
      <div className="grids-scroll flex-1 overflow-y-auto px-7 pt-6 pb-10 max-[680px]:px-3 max-[680px]:pt-3.5 max-[680px]:pb-8">
        <div className="max-w-[1120px] mx-auto flex flex-col gap-[18px]">{children}</div>
      </div>
    </div>
  );
}
export function GridAccessLost({ navigate }: GridAccessLostProps) {
  return (
    <GridShell>
      <div className="px-6 py-10 text-center flex flex-col items-center gap-2.5">
        <AlertTriangle size={28} className="text-[var(--warn-ink)]" />
        <h2 className="m-0 text-base font-semibold text-[var(--text)]">
          This review grid isn&apos;t available
        </h2>
        <p className="m-0 max-w-[440px] text-[13px] text-[var(--muted-text)] leading-normal">
          It may have been deleted, or you may no longer have access to this space.
        </p>
        <Button variant="outline" onClick={() => navigate({ view: "grids" })}>
          <ArrowLeft size={14} /> Back to Data rooms
        </Button>
      </div>
    </GridShell>
  );
}
