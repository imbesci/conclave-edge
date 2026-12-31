import { Copy, Pencil, Plus, Trash2 } from "lucide-react";
import { type Dispatch, type SetStateAction, useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { confirmDialog } from "@/lib/confirm";
import {
  sourcesApi,
  type AdminFileSource,
  type AdminFileSources,
  type FileSourceForm,
} from "@/lib/file-sources";
import { cn } from "@/lib/utils";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/primitives";
import { AdminField, AdminToggle, AdminToggleChip } from "./AdminPrimitives";

const KINDS = { microsoft: "SharePoint and OneDrive", folder: "Network folder" } as const;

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

function useFileSourceSettings() {
  const [data, setData] = useState<AdminFileSources | null>(null);
  const [problem, setProblem] = useState("");
  const load = useCallback(async () => {
    try {
      setData(await sourcesApi.admin());
      setProblem("");
    } catch (err) {
      setProblem((err as Error).message);
    }
  }, []);
  useEffect(() => void load(), [load]);
  const [open, setOpen] = useState<{ source?: AdminFileSource; form: FileSourceForm } | null>(null);
  const set = (patch: Partial<FileSourceForm>) =>
    setOpen((o) => o && { ...o, form: { ...o.form, ...patch } });
  const [saving, setSaving] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!open || saving) return;
    setSaving(true);
    try {
      const form = {
        ...open.form,
        name: open.form.name.trim(),
        client_secret: open.form.client_secret?.trim() || null,
      };
      if (open.source) await sourcesApi.save(open.source.source_id, form);
      else await sourcesApi.add(form);
      setOpen(null);
      await load();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const remove = async (s: AdminFileSource) => {
    const yes = await confirmDialog({
      title: `Remove “${s.name}”?`,
      body: "Nobody can bring files in from it any more, and sign-ins to it are deleted. Files already brought in stay.",
      confirm: "Remove",
      danger: true,
    });
    if (!yes) return;
    try {
      await sourcesApi.remove(s.source_id);
      setOpen(null);
      await load();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };
  const groupName = (id: string) => data?.groups.find((g) => g.group_id === id)?.display_name ?? id;
  const about = (s: AdminFileSource) =>
    [
      s.allowed_groups.length ? `For ${s.allowed_groups.map(groupName).join(", ")}` : "For everyone",
      s.kind === "microsoft" &&
        (s.people === 0
          ? "Nobody has signed in yet"
          : s.people === 1
            ? "1 person signed in"
            : `${s.people} people signed in`),
      s.kind === "folder" && s.settings.path,
    ]
      .filter(Boolean)
      .join(" · ");
  return { data, problem, load, open, setOpen, set, saving, save, remove, about };
}

type FileSourceModalProps = {
  data: AdminFileSources;
  open: { source?: AdminFileSource; form: FileSourceForm };
  setOpen: Dispatch<SetStateAction<{ source?: AdminFileSource; form: FileSourceForm } | null>>;
  set: (patch: Partial<FileSourceForm>) => void;
  saving: boolean;
  save: (e: React.FormEvent) => Promise<void>;
  remove: (s: AdminFileSource) => Promise<void>;
  form: FileSourceForm;
};

function FileSourceModal({ data, open, setOpen, set, saving, save, remove, form }: FileSourceModalProps) {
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
            Pick at least one group. A folder can’t tell people apart, so everyone in these can open
            everything in it.
          </span>
        )}
      </fieldset>

      <AdminToggle
        checked={form.enabled}
        onChange={(enabled) => set({ enabled })}
        label="People can bring files in from it"
      />
    </Modal>
  );
}

export function FileSourcesSection() {
  const { data, problem, load, open, setOpen, set, saving, save, remove, about } = useFileSourceSettings();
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
        <FileSourceModal
          data={data}
          open={open}
          setOpen={setOpen}
          set={set}
          saving={saving}
          save={save}
          remove={remove}
          form={form}
        />
      )}
    </section>
  );
}
