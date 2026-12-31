import { LayoutGrid } from "lucide-react";
import { lazy, Suspense, useState, type ReactNode } from "react";
import { toast } from "sonner";

import type { Message, SourceCitation } from "@/lib/api";
import { navigateSpa } from "@/lib/navigation/navigate-spa";
import { widgetsApi } from "@/lib/widgets/widgets-api";
import { type WidgetOrigin } from "@/lib/widgets/widget-types";
import { closeEvidencePanel } from "../../viewers/evidence/evidence-viewer-helpers";

const WidgetDialog = lazy(() =>
  import("../widget-dialog/WidgetDialog").then((m) => ({ default: m.WidgetDialog })),
);

export function AddToHome({
  from,
  children,
}: {
  from: WidgetOrigin;
  children: (open: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {children(() => setOpen(true))}
      {open && (
        <Suspense fallback={null}>
          <WidgetDialog
            open
            onOpenChange={setOpen}
            from={from}
            onSave={async (draft) => {
              try {
                const { widget_id } = await widgetsApi.add(draft);
                toast.success("Added to your Home page", {
                  action: { label: "Open", onClick: () => navigateSpa(`/board#${widget_id}`) },
                });
                return true;
              } catch (err) {
                toast.error((err as Error).message || "Couldn't add it. Try again.");
                return false;
              }
            }}
          />
        </Suspense>
      )}
    </>
  );
}

export function MessageWidgetAction({ message }: { message: Message }) {
  const sources = Array.isArray(message.body?.sources) ? (message.body.sources as SourceCitation[]) : [];
  if (!sources.some((s) => s.widget)) return null;
  return (
    <AddToHome from={{ message_id: message.message_id }}>
      {(open) => (
        <button
          type="button"
          className="ai-act-btn"
          title="Keep these figures on your Home page, up to date"
          onClick={() => closeEvidencePanel() && open()}
        >
          <LayoutGrid size={14} /> Add to Home
        </button>
      )}
    </AddToHome>
  );
}
