import { confirmDialog } from "@/lib/interface/confirm";
import {
  type AdminFileSources,
  sourcesApi,
  type AdminFileSource,
  type FileSourceForm,
} from "@/lib/files/file-sources";
import { useState, useCallback, useEffect } from "react";
import { toast } from "sonner";

export function useFileSourceSettings() {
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
