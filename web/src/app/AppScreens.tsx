import { Loader2 } from "lucide-react";
import { Suspense } from "react";
import { WorkScreens } from "./WorkScreens";
import type { AppScreensProps } from "./app-screen-props";
import { ToolScreens } from "./ToolScreens";
import { PageScreens } from "./PageScreens";
import { AdminScreens } from "./AdminScreens";

export function AppScreens(props: AppScreensProps) {
  return (
    <Suspense
      fallback={
        <div className="page-view">
          <div className="page-inner">
            <div className="lbl" style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Loader2 size={14} className="animate-spin" /> Loading view…
            </div>
          </div>
        </div>
      }
    >
      <WorkScreens {...props} />
      <ToolScreens {...props} />
      <PageScreens {...props} />
      <AdminScreens {...props} />
    </Suspense>
  );
}
