import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import type { AdminFileSources, AdminFileSource, FileSourceForm } from "@/lib/files/file-sources";
import { Copy, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useFileSourceSettings } from "./useFileSourceSettings";
import { AdminToggle } from "../shared/AdminToggle";
import { AdminToggleChip } from "../shared/AdminToggleChip";
import { AdminField } from "../shared/AdminFields";

export const KINDS = { microsoft: "SharePoint and OneDrive", folder: "Network folder" } as const;
type FileSourceModalProps = {
  data: AdminFileSources;
  open: { source?: AdminFileSource; form: FileSourceForm };
  fileSourceSettings: ReturnType<typeof useFileSourceSettings>;
  form: FileSourceForm;
};
type SourceAppFieldsProps = {
  data: AdminFileSources;
  open: { source?: AdminFileSource; form: FileSourceForm };
  set: (patch: Partial<FileSourceForm>) => void;
  form: FileSourceForm;
};
function SourceAppFields({ data, open, set, form }: SourceAppFieldsProps) {
  return (
    <>
      <div className="form-field">
        <span className="lbl">Redirect address</span>
        <div className="flex items-center gap-2">
          <code className="min-w-0 flex-1 select-all truncate rounded-lg border border-[var(--line)] bg-[var(--surface-subtle)] px-2.5 py-2 text-[12.5px]">
            {data.redirect_uri}
          </code>
          <Button
            size="icon"
            variant="outline"
            title="Copy"
            aria-label="Copy the redirect address"
            onClick={() =>
              void navigator.clipboard.writeText(data.redirect_uri).then(
                () => toast.success("Copied"),
                () => toast.error("Couldn’t copy it. Select it instead."),
              )
            }
          >
            <Copy size={14} />
          </Button>
        </div>
        <span className="lbl">
          Register an app in Microsoft Entra with this address (type: Web) and the delegated permissions
          Files.Read.All, Sites.Read.All, User.Read and offline_access. People then see only what they can
          open there.
        </span>
      </div>
      <div className="form-row-2">
        <AdminField label="Tenant ID">
          <input
            required
            value={form.tenant_id}
            onChange={(e) => set({ tenant_id: e.target.value.trim() })}
          />
        </AdminField>
        <AdminField label="Client ID">
          <input
            required
            value={form.client_id}
            onChange={(e) => set({ client_id: e.target.value.trim() })}
          />
        </AdminField>
      </div>
      <AdminField label="Client secret">
        <input
          type="password"
          autoComplete="off"
          required={!open.source?.has_secret}
          placeholder={open.source?.has_secret ? "Saved. Type a new one to replace it" : ""}
          value={form.client_secret ?? ""}
          onChange={(e) => set({ client_secret: e.target.value })}
        />
      </AdminField>
    </>
  );
}
type FileSourceAudienceProps = {
  data: AdminFileSources;
  form: FileSourceForm;
  set: (patch: Partial<FileSourceForm>) => void;
};

function FileSourceAudience({ data, form, set }: FileSourceAudienceProps) {
  return (
    <fieldset className="form-field">
      <legend className="lbl">Who can use it</legend>
      <div className="mt-1 flex flex-wrap gap-1.5">
        {form.kind === "microsoft" && (
          <AdminToggleChip
            selected={!form.allowed_groups.length}
            ariaPressed={!form.allowed_groups.length}
            onClick={() => set({ allowed_groups: [] })}
          >
            Everyone
          </AdminToggleChip>
        )}
        {data.groups.map((g) => {
          const on = form.allowed_groups.includes(g.group_id);
          return (
            <AdminToggleChip
              key={g.group_id}
              selected={on}
              ariaPressed={on}
              onClick={() =>
                set({
                  allowed_groups: on
                    ? form.allowed_groups.filter((x) => x !== g.group_id)
                    : [...form.allowed_groups, g.group_id],
                })
              }
            >
              {g.display_name}
            </AdminToggleChip>
          );
        })}
      </div>
      {form.kind === "folder" && (
        <span className="lbl">
          Pick at least one group. A folder can’t tell people apart, so everyone in these can open everything
          in it.
        </span>
      )}
    </fieldset>
  );
}

export function FileSourceModal({ data, open, fileSourceSettings, form }: FileSourceModalProps) {
  const { setOpen, set, saving, save, remove } = fileSourceSettings;

  return (
    <Modal
      open
      onOpenChange={(v) => !v && setOpen(null)}
      title={open.source ? open.source.name : KINDS[form.kind]}
      ariaLabel={KINDS[form.kind]}
      formId="file-source-form"
      onSubmit={(e) => void save(e)}
      footer={
        <>
          {open.source && (
            <Button variant="ghost" className="mr-auto" onClick={() => void remove(open.source!)}>
              <Trash2 size={13} /> Remove
            </Button>
          )}
          <Button variant="outline" onClick={() => setOpen(null)}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="accent"
            disabled={saving || (form.kind === "folder" && !form.allowed_groups.length)}
          >
            {saving ? "Saving…" : open.source ? "Save" : "Add"}
          </Button>
        </>
      }
    >
      <AdminField label="Name">
        <input
          required
          autoFocus
          minLength={2}
          maxLength={60}
          value={form.name}
          placeholder="What people will see, e.g. Deal archive"
          onChange={(e) => set({ name: e.target.value })}
        />
      </AdminField>

      {form.kind === "microsoft" ? (
        <SourceAppFields data={data} open={open} set={set} form={form} />
      ) : (
        <AdminField
          label="Folder on the server"
          hint={
            data.folders_allowed
              ? "It has to be connected to the Conclave server."
              : "No folders are open to Conclave yet. Whoever runs the server has to set CONCLAVE_FILE_SHARE_ROOTS first."
          }
        >
          <input
            required
            value={form.path}
            placeholder="/mnt/deals"
            onChange={(e) => set({ path: e.target.value })}
          />
        </AdminField>
      )}

      <FileSourceAudience data={data} form={form} set={set} />

      <AdminToggle
        checked={form.enabled}
        onChange={(enabled) => set({ enabled })}
        label="People can bring files in from it"
      />
    </Modal>
  );
}
