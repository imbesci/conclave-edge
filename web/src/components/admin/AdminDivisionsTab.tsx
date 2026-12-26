import { Building2, Hash, Pencil, Plus, Shield } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { api, type Division, type Space } from "@/lib/api";
import { changedFields, rebaseForm, wholeNumberIn } from "@/lib/form-merge";
import { Modal } from "../ui/Modal";
import { Badge, Button } from "../ui/primitives";
import {
  AdminAlertBanner, AdminCard, AdminCardHeader, AdminEmptyState, AdminField,
  AdminFilterBar, AdminMetaGrid, AdminMetaItem, AdminSubRow, AdminToggle,
} from "./AdminPrimitives";

type AdminDivisionsTabProps = {
  divisions: Division[];
  divisionSpaces: Space[];
  settingsIn: string[];
  spacesIn: string[];
  onChanged: () => void;
};

type DivisionForm = {
  display_name: string;
  group_ids: string;
  enabled_tools: string;
  label_mode: string;
  token_budget_per_task: string;
  max_concurrent_tasks_per_room: string;
  allow_cross_division_rooms: boolean;
};

const divisionForm = (d: Partial<Division>): DivisionForm => ({
  display_name: d.display_name ?? "",
  group_ids: (d.group_ids ?? []).join(", "),
  enabled_tools: (d.enabled_tools ?? []).join(", "),
  label_mode: d.label_mode ?? "per_person",
  token_budget_per_task: String(d.token_budget_per_task ?? 1000000),
  max_concurrent_tasks_per_room: String(d.max_concurrent_tasks_per_room ?? 3),
  allow_cross_division_rooms: d.allow_cross_division_rooms ?? true,
});

const NUMBER_LIMITS: Partial<Record<keyof DivisionForm, { label: string; min: number; max: number }>> = {
  token_budget_per_task: { label: "Token budget per task", min: 1000, max: 5000000 },
  max_concurrent_tasks_per_room: { label: "Max concurrent tasks per room", min: 1, max: 50 },
};

const splitCsv = (raw: string) => raw.split(",").map((s) => s.trim()).filter(Boolean);
const parseAdmission = (raw: string): string[][] => raw.split(";").map(splitCsv).filter((c) => c.length > 0);
const formatAdmission = (adm?: string[][]): string => (adm?.length ? adm.map((c) => c.join(", ")).join(" ; ") : "");

export function AdminDivisionsTab({ divisions, divisionSpaces, settingsIn, spacesIn, onChanged }: AdminDivisionsTabProps) {
  const [search, setSearch] = useState("");
  const [modeFilter, setModeFilter] = useState<"all" | "per_person" | "strict">("all");
  const [editDiv, setEditDiv] = useState<Division | null>(null);
  const [divForm, setDivForm] = useState<DivisionForm>(() => divisionForm({}));
  const [divChanged, setDivChanged] = useState(false);
  const [savingDiv, setSavingDiv] = useState(false);

  const [createSpaceDiv, setCreateSpaceDiv] = useState<Division | null>(null);
  const [spaceForm, setSpaceForm] = useState({ name: "", admission: "", barriers: "", label_mode: "per_person" as "per_person" | "strict" });
  const [creatingSpace, setCreatingSpace] = useState(false);

  const [admSpace, setAdmSpace] = useState<Space | null>(null);
  const [adm, setAdm] = useState({ input: "", barriers: "", mode: "per_person" as "per_person" | "strict" });
  const [admPreview, setAdmPreview] = useState<{
    current_members: number; would_remove_count: number; running_tasks_to_cancel: number;
    permitted_labels_before: number; permitted_labels_after: number;
  } | null>(null);
  const [admBusy, setAdmBusy] = useState(false);

  const filteredDivisions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return divisions.filter((d) => {
      if (modeFilter !== "all" && d.label_mode !== modeFilter) return false;
      if (!q) return true;
      const divSpaces = divisionSpaces.filter((s) => s.division_id === d.division_id);
      return [d.display_name, d.division_id, ...d.group_ids, ...divSpaces.map((s) => s.name)].some((s) => s.toLowerCase().includes(q));
    });
  }, [divisions, divisionSpaces, search, modeFilter]);

  const saveDiv = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editDiv || savingDiv) return;
    const base = divisionForm(editDiv);
    const changed = changedFields(base, divForm);
    if (changed.length === 0) return void toast.info("Nothing has changed.");

    const body: Record<string, unknown> = {};
    for (const field of changed) {
      const value = divForm[field];
      const limit = NUMBER_LIMITS[field];
      if (limit) {
        const n = wholeNumberIn(String(value), limit.min, limit.max);
        if (n === null) return void toast.error(`${limit.label} must be a whole number from ${limit.min} to ${limit.max}.`);
        body[field] = n;
      } else if (field === "group_ids" || field === "enabled_tools") body[field] = splitCsv(String(value));
      else body[field] = typeof value === "string" ? value.trim() : value;
    }
    setSavingDiv(true);
    try {
      const latest = (await api.divisions()).find((d) => d.division_id === editDiv.division_id);
      if (latest && changedFields(base, divisionForm(latest)).length > 0) {
        setDivForm(rebaseForm(base, divForm, divisionForm(latest)));
        setEditDiv(latest);
        setDivChanged(true);
        toast.error("Someone else changed this division. Check it, then save again.");
        return;
      }
      await api.patchDivision(editDiv.division_id, body);
      toast.success(`Updated ${divForm.display_name.trim()}`);
      setEditDiv(null);
      onChanged();
    } catch (err) { toast.error((err as Error).message || "Could not update division"); }
    finally { setSavingDiv(false); }
  };

  const submitCreateSpace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createSpaceDiv || !spaceForm.name.trim() || creatingSpace) return;
    setCreatingSpace(true);
    try {
      await api.createDivisionSpace(createSpaceDiv.division_id, {
        name: spaceForm.name.trim(), admission: parseAdmission(spaceForm.admission),
        barriers: splitCsv(spaceForm.barriers), label_mode: spaceForm.label_mode,
      });
      toast.success(`Created division space "${spaceForm.name.trim()}"`);
      setCreateSpaceDiv(null);
      onChanged();
    } catch (err) { toast.error((err as Error).message || "Could not create division space"); }
    finally { setCreatingSpace(false); }
  };

  const admissionPayload = () => ({ admission: parseAdmission(adm.input), barriers: splitCsv(adm.barriers), label_mode: adm.mode });

  const runAdmission = async (apply: boolean) => {
    if (!admSpace || admBusy) return;
    setAdmBusy(true);
    try {
      if (apply) {
        const res = await api.updateAdmission(admSpace.space_id, admissionPayload());
        toast.success(`Updated admission → epoch e${res.epoch} (${res.removed_count} member(s) removed)`);
        setAdmSpace(null);
        onChanged();
      } else {
        setAdmPreview(await api.previewAdmission(admSpace.space_id, admissionPayload()));
      }
    } catch (err) { toast.error((err as Error).message || (apply ? "Could not update admission" : "Preview failed")); }
    finally { setAdmBusy(false); }
  };

  return (
    <div data-testid="conclave-admin-divisions-tab" className="flex flex-col gap-3">
      <AdminFilterBar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search divisions, groups, or spaces…"
        searchAriaLabel="Search divisions and spaces"
        filters={
          <select className="admin-select-compact" aria-label="Filter label mode" value={modeFilter} onChange={(e) => setModeFilter(e.target.value as typeof modeFilter)}>
            <option value="all">All label modes</option>
            <option value="per_person">Per-person IFC</option>
            <option value="strict">Strict IFC</option>
          </select>
        }
      />

      {filteredDivisions.length === 0 ? (
        <AdminEmptyState icon={<Building2 size={22} />} title="No matching divisions" />
      ) : (
        <div className="flex flex-col gap-3">
          {filteredDivisions.map((d) => {
            const spaces = divisionSpaces.filter((s) => s.division_id === d.division_id);
            const maySet = settingsIn.includes(d.division_id);
            const mayMakeSpaces = spacesIn.includes(d.division_id);
            return (
              <AdminCard key={d.division_id}>
                <AdminCardHeader
                  title={d.display_name}
                  badges={
                    <>
                      <Badge variant="outline">{d.division_id}</Badge>
                      <Badge variant={d.label_mode === "strict" ? "warning" : "secondary"}>{d.label_mode}</Badge>
                      {!d.allow_cross_division_rooms && <Badge variant="destructive">No cross-division rooms</Badge>}
                    </>
                  }
                  actions={(maySet || mayMakeSpaces) && (
                    <>
                      {mayMakeSpaces && <Button size="sm" variant="outline" onClick={() => { setCreateSpaceDiv(d); setSpaceForm({ name: "", admission: d.group_ids[0] ?? "", barriers: "", label_mode: d.label_mode }); }}><Plus size={12} /> New space</Button>}
                      {maySet && <Button size="sm" variant="ghost" onClick={() => { setEditDiv(d); setDivForm(divisionForm(d)); setDivChanged(false); }}><Pencil size={12} /> Edit division</Button>}
                    </>
                  )}
                />
                <AdminMetaGrid>
                  <AdminMetaItem label="Groups">
                    {d.group_ids.length ? d.group_ids.map((g) => <Badge key={g} variant="outline">{g}</Badge>) : <span className="lbl">none</span>}
                  </AdminMetaItem>
                  <AdminMetaItem label="Tool ceiling">
                    <span className="lbl">{d.enabled_tools.length ? d.enabled_tools.join(", ") : "All platform tools"}</span>
                  </AdminMetaItem>
                  <AdminMetaItem label="Limits">
                    <span>{d.token_budget_per_task.toLocaleString()} tok/task · max {d.max_concurrent_tasks_per_room} concurrent</span>
                  </AdminMetaItem>
                </AdminMetaGrid>
                <div className="flex flex-col gap-[7px] border-t border-[var(--line)] pt-2.5">
                  <div className="lbl font-semibold">Division Spaces ({spaces.length})</div>
                  {spaces.length === 0 ? <div className="lbl">No division spaces created yet.</div> : spaces.map((sp) => (
                    <AdminSubRow key={sp.space_id}>
                      <div className="flex flex-wrap items-center gap-2">
                        <Hash size={13} className="text-muted-foreground" />
                        <strong className="text-[13px]">{sp.name}</strong>
                        <Badge variant="outline">e{sp.current_epoch}</Badge>
                        {sp.label_mode && <Badge variant={sp.label_mode === "strict" ? "warning" : "secondary"}>{sp.label_mode}</Badge>}
                        {sp.admission?.length ? <span className="lbl">Admission rule: <code>{formatAdmission(sp.admission)}</code></span> : null}
                        {sp.barriers?.length ? <span className="lbl">Barriers: <code>{sp.barriers.join(", ")}</code></span> : null}
                      </div>
                      {mayMakeSpaces && (
                        <Button size="sm" variant="outline" onClick={() => { setAdmSpace(sp); setAdm({ input: formatAdmission(sp.admission), barriers: (sp.barriers ?? []).join(", "), mode: sp.label_mode ?? "per_person" }); setAdmPreview(null); }}>
                          <Shield size={12} /> Admission
                        </Button>
                      )}
                    </AdminSubRow>
                  ))}
                </div>
              </AdminCard>
            );
          })}
        </div>
      )}

      <Modal
        open={Boolean(editDiv)} onOpenChange={(v) => !v && setEditDiv(null)}
        title={`Edit Division · ${editDiv?.display_name ?? ""}`} ariaLabel="Edit division"
        formId="div-edit-form" onSubmit={(e) => void saveDiv(e)}
        footer={<><Button variant="outline" onClick={() => setEditDiv(null)}>Cancel</Button><Button type="submit" variant="accent" disabled={savingDiv}>{savingDiv ? "Saving…" : "Save division"}</Button></>}
      >
        {divChanged && <div className="safe-note" role="status">Someone else changed this division while you were editing. The form shows the new settings with your edits kept. Check them before you save.</div>}
        <AdminField label="Display name"><input required value={divForm.display_name} onChange={(e) => setDivForm((f) => ({ ...f, display_name: e.target.value }))} /></AdminField>
        <AdminField label="Owned entitlement groups (comma-separated)"><input value={divForm.group_ids} onChange={(e) => setDivForm((f) => ({ ...f, group_ids: e.target.value }))} /></AdminField>
        <AdminField label="Enabled tools ceiling (comma-separated, blank = all)"><input value={divForm.enabled_tools} onChange={(e) => setDivForm((f) => ({ ...f, enabled_tools: e.target.value }))} /></AdminField>
        <div className="form-row-3">
          <AdminField label="Label mode">
            <select value={divForm.label_mode} onChange={(e) => setDivForm((f) => ({ ...f, label_mode: e.target.value }))}>
              <option value="per_person">per_person</option>
              <option value="strict">strict</option>
            </select>
          </AdminField>
          <AdminField label="Token budget / task">
            <input type="number" required min={NUMBER_LIMITS.token_budget_per_task!.min} max={NUMBER_LIMITS.token_budget_per_task!.max} value={divForm.token_budget_per_task} onChange={(e) => setDivForm((f) => ({ ...f, token_budget_per_task: e.target.value }))} />
          </AdminField>
          <AdminField label="Max concurrent / room">
            <input type="number" required min={NUMBER_LIMITS.max_concurrent_tasks_per_room!.min} max={NUMBER_LIMITS.max_concurrent_tasks_per_room!.max} value={divForm.max_concurrent_tasks_per_room} onChange={(e) => setDivForm((f) => ({ ...f, max_concurrent_tasks_per_room: e.target.value }))} />
          </AdminField>
        </div>
        <AdminToggle checked={divForm.allow_cross_division_rooms} onChange={(allow_cross_division_rooms) => setDivForm((f) => ({ ...f, allow_cross_division_rooms }))} label="Allow cross-division private rooms" />
      </Modal>

      <Modal
        open={Boolean(createSpaceDiv)} onOpenChange={(v) => !v && setCreateSpaceDiv(null)}
        title={`New Space in ${createSpaceDiv?.display_name ?? ""}`} ariaLabel="Create division space"
        formId="create-div-space-form" onSubmit={(e) => void submitCreateSpace(e)}
        footer={<><Button variant="outline" onClick={() => setCreateSpaceDiv(null)}>Cancel</Button><Button type="submit" variant="accent" disabled={creatingSpace}>{creatingSpace ? "Creating…" : "Create space"}</Button></>}
      >
        <AdminField label="Space name *"><input required value={spaceForm.name} onChange={(e) => setSpaceForm((f) => ({ ...f, name: e.target.value }))} placeholder="e.g. Credit Special Situations" /></AdminField>
        <AdminField label="Admission DNF groups (comma = AND, semicolon = OR)"><input value={spaceForm.admission} onChange={(e) => setSpaceForm((f) => ({ ...f, admission: e.target.value }))} placeholder="credit, analysts ; credit-md" /></AdminField>
        <div className="form-row-2">
          <AdminField label="Information barriers (comma-separated)"><input value={spaceForm.barriers} onChange={(e) => setSpaceForm((f) => ({ ...f, barriers: e.target.value }))} placeholder="wall-ibd" /></AdminField>
          <AdminField label="Label mode">
            <select value={spaceForm.label_mode} onChange={(e) => setSpaceForm((f) => ({ ...f, label_mode: e.target.value as "per_person" | "strict" }))}>
              <option value="per_person">per_person</option>
              <option value="strict">strict</option>
            </select>
          </AdminField>
        </div>
      </Modal>

      <Modal
        open={Boolean(admSpace)} onOpenChange={(v) => !v && setAdmSpace(null)}
        title={`Admission & Barriers · ${admSpace?.name ?? ""}`} ariaLabel="Edit space admission"
        formId="adm-edit-form" onSubmit={(e) => { e.preventDefault(); void runAdmission(true); }}
        footer={
          <>
            <Button variant="outline" onClick={() => setAdmSpace(null)}>Cancel</Button>
            <Button variant="outline" disabled={admBusy} onClick={() => void runAdmission(false)}>Dry-run impact</Button>
            <Button type="submit" variant="accent" disabled={admBusy}>Apply &amp; bump epoch</Button>
          </>
        }
      >
        <AdminField label="Admission DNF (comma = AND, semicolon = OR)">
          <input value={adm.input} onChange={(e) => { setAdm((a) => ({ ...a, input: e.target.value })); setAdmPreview(null); }} />
        </AdminField>
        <div className="form-row-2">
          <AdminField label="Barriers (comma-separated)">
            <input value={adm.barriers} onChange={(e) => { setAdm((a) => ({ ...a, barriers: e.target.value })); setAdmPreview(null); }} />
          </AdminField>
          <AdminField label="Label mode">
            <select value={adm.mode} onChange={(e) => { setAdm((a) => ({ ...a, mode: e.target.value as "per_person" | "strict" })); setAdmPreview(null); }}>
              <option value="per_person">per_person</option>
              <option value="strict">strict</option>
            </select>
          </AdminField>
        </div>
        {admPreview && (
          <AdminAlertBanner tone="info" className="text-[12.5px] leading-relaxed">
            <strong>Dry-run impact preview:</strong> {admPreview.current_members} current member(s) · <b>{admPreview.would_remove_count}</b> would be removed · <b>{admPreview.running_tasks_to_cancel}</b> running task(s) cancelled · permitted labels: {admPreview.permitted_labels_before} → {admPreview.permitted_labels_after}.
          </AdminAlertBanner>
        )}
      </Modal>
    </div>
  );
}
