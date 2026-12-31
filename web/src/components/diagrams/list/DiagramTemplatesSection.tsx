import { Badge } from "@/components/ui/Badge";
import type { Space } from "@/lib/api";
import type { DiagramTemplate } from "@/lib/diagrams/diagram-types";
import { Loader2 } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { DG_GRID_CLS, DG_CARD_CLS, DG_META_CLS } from "./diagrams-constants";
import { CardGridSkeleton } from "@/components/ui/Skeleton";

type DiagramTemplatesSectionProps = {
  memberSpaces: Space[];
  defaultSpaceId: string;
  setDefaultSpaceId: Dispatch<SetStateAction<string>>;
  templates: DiagramTemplate[];
  loadingTemplates: boolean;
  spaceFilter: string;
  startingTemplate: string | null;
  quickStartTemplate: (templateId: string) => Promise<void>;
};
export function DiagramTemplatesSection({
  memberSpaces,
  defaultSpaceId,
  setDefaultSpaceId,
  templates,
  loadingTemplates,
  spaceFilter,
  startingTemplate,
  quickStartTemplate,
}: DiagramTemplatesSectionProps) {
  return (
    <section className="page-sec" aria-label="Starter templates">
      <div className="page-sec-head">
        <h2 className="page-sec-title">Templates</h2>
        {memberSpaces.length > 0 && (
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
            <label htmlFor="dg-default-room" className="lbl shrink-0">
              Create in
            </label>
            <select
              id="dg-default-room"
              aria-label="Space for new diagram"
              className="version-select !max-w-[220px]"
              value={spaceFilter !== "all" ? spaceFilter : defaultSpaceId}
              onChange={(e) => setDefaultSpaceId(e.target.value)}
            >
              {memberSpaces.map((sp) => (
                <option key={sp.space_id} value={sp.space_id}>
                  {sp.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {loadingTemplates ? (
        <CardGridSkeleton count={4} />
      ) : (
        <div className={DG_GRID_CLS}>
          {templates.map((tpl) => {
            const busy = startingTemplate === tpl.template_id;
            return (
              <button
                key={tpl.template_id}
                type="button"
                className={DG_CARD_CLS}
                disabled={busy || memberSpaces.length === 0}
                onClick={() => void quickStartTemplate(tpl.template_id)}
              >
                <div className="flex items-center justify-between gap-2">
                  <strong className="text-[13.5px]">{tpl.title}</strong>
                  <Badge variant="outline">{tpl.category}</Badge>
                </div>
                <div className="lbl text-[12.5px] leading-[1.45]">{tpl.description}</div>
                <div className={DG_META_CLS}>
                  {busy ? (
                    <>
                      <Loader2 size={12} className="animate-spin" />
                      <span>Creating…</span>
                    </>
                  ) : tpl.node_count > 0 ? (
                    <span>
                      {tpl.node_count} shapes · {tpl.edge_count} links
                    </span>
                  ) : (
                    <span>Empty whiteboard</span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
