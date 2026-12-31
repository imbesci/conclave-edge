import { Pencil, Plus } from "lucide-react";

import { type AdminFileSource, type FileSourceForm } from "@/lib/files/file-sources";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/Button";
import { FileSourceModal } from "./FileSourceModal";
import { useFileSourceSettings } from "./useFileSourceSettings";

const blank = (kind: FileSourceForm["kind"]): FileSourceForm => ({
  kind,
  name: kind === "microsoft" ? "SharePoint and OneDrive" : "",
  tenant_id: "",
  client_id: "",
  client_secret: null,
  path: "",
  allowed_groups: [],
  enabled: true,
});

const formOf = (s: AdminFileSource): FileSourceForm => ({
  kind: s.kind,
  name: s.name,
  tenant_id: s.settings.tenant_id ?? "",
  client_id: s.settings.client_id ?? "",
  client_secret: null,
  path: s.settings.path ?? "",
  allowed_groups: s.allowed_groups,
  enabled: s.enabled,
});

export function FileSourcesSection() {
  const fileSourceSettings = useFileSourceSettings();
  const { data, problem, load, open, setOpen, about } = fileSourceSettings;
  const form = open?.form;
  return (
    <section className="page-sec" data-testid="conclave-file-sources">
      <div className="page-sec-head">
        <h2 className="page-sec-title">File sources</h2>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={!data}
            onClick={() => setOpen({ form: blank("microsoft") })}
          >
            <Plus size={13} /> SharePoint and OneDrive
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={!data}
            onClick={() => setOpen({ form: blank("folder") })}
          >
            <Plus size={13} /> Network folder
          </Button>
        </div>
      </div>

      {problem ? (
        <div className="alert-box" role="alert">
          File sources didn’t load. {problem}{" "}
          <button type="button" className="link-btn" onClick={() => void load()}>
            Try again
          </button>
        </div>
      ) : (
        <div className="row-list">
          {data && !data.sources.length && (
            <div className="list-row lbl">
              None yet. Add one, and people can bring files into a chat or data room from it.
            </div>
          )}
          {data?.sources.map((s) => (
            <div key={s.source_id} className="list-row flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-3">
                  <strong className="list-row-title">{s.name}</strong>
                  {(s.problem || !s.enabled) && (
                    <span className={cn("state lbl", s.problem && s.enabled && "is-bad")}>
                      {s.enabled ? s.problem : "Off"}
                    </span>
                  )}
                </div>
                <div className="list-row-meta truncate" title={about(s)}>
                  {about(s)}
                </div>
              </div>
              <Button
                size="icon"
                variant="ghost"
                title="Change"
                aria-label={`Change ${s.name}`}
                onClick={() => setOpen({ source: s, form: formOf(s) })}
              >
                <Pencil size={14} />
              </Button>
            </div>
          ))}
        </div>
      )}

      {open && form && data && (
        <FileSourceModal data={data} open={open} fileSourceSettings={fileSourceSettings} form={form} />
      )}
    </section>
  );
}
