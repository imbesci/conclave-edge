import {
  Building2,
  Hash,
  Pencil,
  Plus,
  Search,
  Shield,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { api, type Division, type Space } from "@/lib/api";
import { changedFields, rebaseForm, wholeNumberIn } from "@/lib/form-merge";
import { Badge, Button } from "../ui/primitives";

type AdminDivisionsTabProps = {
  divisions: Division[];
  divisionSpaces: Space[];
  /** The divisions this person may change the settings of, and those they may make spaces in. */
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

/** The limits core holds these to. */
const NUMBER_LIMITS: Partial<Record<keyof DivisionForm, { label: string; min: number; max: number }>> = {
  token_budget_per_task: { label: "Token budget per task", min: 1000, max: 5000000 },
  max_concurrent_tasks_per_room: { label: "Max concurrent tasks per room", min: 1, max: 50 },
};

function parseAdmissionString(raw: string): string[][] {
  return raw
    .split(";")
    .map((clause) =>
      clause
        .split(",")
        .map((g) => g.trim())
        .filter(Boolean),
    )
    .filter((clause) => clause.length > 0);
}

function formatAdmission(adm?: string[][]): string {
  if (!adm?.length) return "";
  return adm.map((c) => c.join(", ")).join(" ; ");
}

export function AdminDivisionsTab({
  divisions,
  divisionSpaces,
  settingsIn,
  spacesIn,
  onChanged,
}: AdminDivisionsTabProps) {
  const [search, setSearch] = useState("");
  const [modeFilter, setModeFilter] = useState<"all" | "per_person" | "strict">("all");

  // Edit Division modal
  const [editDiv, setEditDiv] = useState<Division | null>(null);
  const [divForm, setDivForm] = useState<DivisionForm>(() => divisionForm({}));
  const [divChanged, setDivChanged] = useState(false);
  const [savingDiv, setSavingDiv] = useState(false);

  // Create Space modal
  const [createSpaceDiv, setCreateSpaceDiv] = useState<Division | null>(null);
  const [spaceForm, setSpaceForm] = useState({
    name: "",
    admission: "",
    barriers: "",
    label_mode: "per_person" as "per_person" | "strict",
  });
  const [creatingSpace, setCreatingSpace] = useState(false);

  // Edit Space Admission modal + dry-run preview
  const [admSpace, setAdmSpace] = useState<Space | null>(null);
  const [admInput, setAdmInput] = useState("");
  const [admBarriers, setAdmBarriers] = useState("");
  const [admMode, setAdmMode] = useState<"per_person" | "strict">("per_person");
  const [admPreview, setAdmPreview] = useState<{
    current_members: number;
    would_remove_count: number;
    running_tasks_to_cancel: number;
    permitted_labels_before: number;
    permitted_labels_after: number;
  } | null>(null);
  const [admBusy, setAdmBusy] = useState(false);

  const filteredDivisions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return divisions.filter((d) => {
      if (modeFilter !== "all" && d.label_mode !== modeFilter) return false;
      if (!q) return true;
      const divSpaces = divisionSpaces.filter((s) => s.division_id === d.division_id);
      return (
        d.display_name.toLowerCase().includes(q) ||
        d.division_id.toLowerCase().includes(q) ||
        d.group_ids.some((g) => g.toLowerCase().includes(q)) ||
        divSpaces.some((s) => s.name.toLowerCase().includes(q))
      );
    });
  }, [divisions, divisionSpaces, search, modeFilter]);

  const openEditDiv = (d: Division) => {
    setEditDiv(d);
    setDivForm(divisionForm(d));
    setDivChanged(false);
  };

  const saveDiv = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editDiv || savingDiv) return;
    const base = divisionForm(editDiv);
    const changed = changedFields(base, divForm);
    if (changed.length === 0) {
      toast.info("Nothing has changed.");
      return;
    }
    const body: Record<string, unknown> = {};
    for (const field of changed) {
      const value = divForm[field];
      const limit = NUMBER_LIMITS[field];
      if (limit) {
        const n = wholeNumberIn(String(value), limit.min, limit.max);
        if (n === null) {
          toast.error(`${limit.label} must be a whole number from ${limit.min} to ${limit.max}.`);
          return;
        }
        body[field] = n;
      } else if (field === "group_ids" || field === "enabled_tools") {
        body[field] = String(value)
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean);
      } else body[field] = typeof value === "string" ? value.trim() : value;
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
    } catch (err) {
      toast.error((err as Error).message || "Could not update division");
    } finally {
      setSavingDiv(false);
    }
  };

  const openCreateSpace = (d: Division) => {
    setCreateSpaceDiv(d);
    setSpaceForm({
      name: "",
      admission: d.group_ids[0] ?? "",
      barriers: "",
      label_mode: d.label_mode,
    });
  };

  const submitCreateSpace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createSpaceDiv || !spaceForm.name.trim() || creatingSpace) return;
    setCreatingSpace(true);
    try {
      await api.createDivisionSpace(createSpaceDiv.division_id, {
        name: spaceForm.name.trim(),
        admission: parseAdmissionString(spaceForm.admission),
        barriers: spaceForm.barriers
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        label_mode: spaceForm.label_mode,
      });
      toast.success(`Created division space "${spaceForm.name.trim()}"`);
      setCreateSpaceDiv(null);
      onChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not create division space");
    } finally {
      setCreatingSpace(false);
    }
  };

  const openAdmissionModal = (sp: Space) => {
    setAdmSpace(sp);
    setAdmInput(formatAdmission(sp.admission));
    setAdmBarriers((sp.barriers ?? []).join(", "));
    setAdmMode(sp.label_mode ?? "per_person");
    setAdmPreview(null);
  };

  const previewAdmission = async () => {
    if (!admSpace || admBusy) return;
    setAdmBusy(true);
    try {
      const res = await api.previewAdmission(admSpace.space_id, {
        admission: parseAdmissionString(admInput),
        barriers: admBarriers
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        label_mode: admMode,
      });
      setAdmPreview(res);
    } catch (err) {
      toast.error((err as Error).message || "Preview failed");
    } finally {
      setAdmBusy(false);
    }
  };

  const applyAdmission = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!admSpace || admBusy) return;
    setAdmBusy(true);
    try {
      const res = await api.updateAdmission(admSpace.space_id, {
        admission: parseAdmissionString(admInput),
        barriers: admBarriers
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        label_mode: admMode,
      });
      toast.success(
        `Updated admission → epoch e${res.epoch} (${res.removed_count} member(s) removed)`,
      );
      setAdmSpace(null);
      onChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not update admission");
    } finally {
      setAdmBusy(false);
    }
  };

  return (
    <div
      data-testid="conclave-admin-divisions-tab"
      style={{ display: "flex", flexDirection: "column", gap: 12 }}
    >
      <div className="admin-toolbar">
        <div className="admin-search-wrap">
          <Search
            size={13}
            className="nav-search-icon"
            style={{ position: "absolute", top: "50%", transform: "translateY(-50%)", color: "var(--muted-text)" }}
          />
          <input
            className="admin-search-input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search divisions, groups, or spaces…"
            aria-label="Search divisions and spaces"
          />
        </div>

        <select
          className="admin-select-compact"
          aria-label="Filter label mode"
          value={modeFilter}
          onChange={(e) => setModeFilter(e.target.value as any)}
        >
          <option value="all">All label modes</option>
          <option value="per_person">Per-person IFC</option>
          <option value="strict">Strict IFC</option>
        </select>
      </div>

      {filteredDivisions.length === 0 ? (
        <div className="admin-empty">
          <Building2 size={22} />
          <strong>No matching divisions</strong>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {filteredDivisions.map((d) => {
            const spaces = divisionSpaces.filter((s) => s.division_id === d.division_id);
            const maySet = settingsIn.includes(d.division_id);
            const mayMakeSpaces = spacesIn.includes(d.division_id);

            return (
              <article key={d.division_id} className="policy-card">
                <div className="policy-card-head">
                  <div>
                    <div className="policy-title-row">
                      <span className="policy-title">{d.display_name}</span>
                      <Badge variant="outline">{d.division_id}</Badge>
                      <Badge variant={d.label_mode === "strict" ? "warning" : "secondary"}>
                        {d.label_mode}
                      </Badge>
                      {!d.allow_cross_division_rooms && (
                        <Badge variant="destructive">No cross-division rooms</Badge>
                      )}
                    </div>
                  </div>
                  {(maySet || mayMakeSpaces) && (
                    <div className="policy-actions">
                      {mayMakeSpaces && (
                        <Button size="sm" variant="outline" onClick={() => openCreateSpace(d)}>
                          <Plus size={12} /> New space
                        </Button>
                      )}
                      {maySet && (
                        <Button size="sm" variant="ghost" onClick={() => openEditDiv(d)}>
                          <Pencil size={12} /> Edit division
                        </Button>
                      )}
                    </div>
                  )}
                </div>

                <div className="policy-meta-grid">
                  <div className="policy-kv">
                    <span className="policy-k">Groups</span>
                    {d.group_ids.length ? (
                      d.group_ids.map((g) => (
                        <Badge key={g} variant="outline">
                          {g}
                        </Badge>
                      ))
                    ) : (
                      <span className="lbl">none</span>
                    )}
                  </div>
                  <div className="policy-kv">
                    <span className="policy-k">Tool ceiling</span>
                    <span className="lbl">
                      {d.enabled_tools.length ? d.enabled_tools.join(", ") : "All platform tools"}
                    </span>
                  </div>
                  <div className="policy-kv">
                    <span className="policy-k">Limits</span>
                    <span>
                      {d.token_budget_per_task.toLocaleString()} tok/task · max{" "}
                      {d.max_concurrent_tasks_per_room} concurrent
                    </span>
                  </div>
                </div>

                <div className="admin-sublist">
                  <div className="lbl" style={{ fontWeight: 600 }}>
                    Division Spaces ({spaces.length})
                  </div>
                  {spaces.length === 0 ? (
                    <div className="lbl">No division spaces created yet.</div>
                  ) : (
                    spaces.map((sp) => (
                      <div key={sp.space_id} className="admin-subrow">
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <Hash size={13} className="text-muted-foreground" />
                          <strong style={{ fontSize: 13 }}>{sp.name}</strong>
                          <Badge variant="outline">e{sp.current_epoch}</Badge>
                          {sp.label_mode && (
                            <Badge variant={sp.label_mode === "strict" ? "warning" : "secondary"}>
                              {sp.label_mode}
                            </Badge>
                          )}
                          {sp.admission && sp.admission.length > 0 && (
                            <span className="lbl">
                              Admission rule: <code>{formatAdmission(sp.admission)}</code>
                            </span>
                          )}
                          {sp.barriers && sp.barriers.length > 0 && (
                            <span className="lbl">
                              Barriers: <code>{sp.barriers.join(", ")}</code>
                            </span>
                          )}
                        </div>
                        {mayMakeSpaces && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openAdmissionModal(sp)}
                          >
                            <Shield size={12} /> Admission
                          </Button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Edit Division Modal */}
      {editDiv && (
        <div
          className="overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Edit division"
          onClick={() => setEditDiv(null)}
        >
          <div className="admin-modal" onClick={(e) => e.stopPropagation()}>
            <div className="admin-modal-head">
              <h2>Edit Division · {editDiv.display_name}</h2>
              <Button size="icon" variant="ghost" onClick={() => setEditDiv(null)}>
                <X size={15} />
              </Button>
            </div>
            <form
              id="div-edit-form"
              className="admin-modal-body"
              onSubmit={(e) => void saveDiv(e)}
            >
              {divChanged && (
                <div className="safe-note" role="status">
                  Someone else changed this division while you were editing. The form shows the new settings with your
                  edits kept. Check them before you save.
                </div>
              )}
              <label className="form-field">
                <span className="lbl">Display name</span>
                <input
                  required
                  value={divForm.display_name}
                  onChange={(e) => setDivForm((f) => ({ ...f, display_name: e.target.value }))}
                />
              </label>
              <label className="form-field">
                <span className="lbl">Owned entitlement groups (comma-separated)</span>
                <input
                  value={divForm.group_ids}
                  onChange={(e) => setDivForm((f) => ({ ...f, group_ids: e.target.value }))}
                />
              </label>
              <label className="form-field">
                <span className="lbl">Enabled tools ceiling (comma-separated, blank = all)</span>
                <input
                  value={divForm.enabled_tools}
                  onChange={(e) => setDivForm((f) => ({ ...f, enabled_tools: e.target.value }))}
                />
              </label>
              <div className="form-row-3">
                <label className="form-field">
                  <span className="lbl">Label mode</span>
                  <select
                    value={divForm.label_mode}
                    onChange={(e) =>
                      setDivForm((f) => ({ ...f, label_mode: e.target.value as any }))
                    }
                  >
                    <option value="per_person">per_person</option>
                    <option value="strict">strict</option>
                  </select>
                </label>
                <label className="form-field">
                  <span className="lbl">Token budget / task</span>
                  <input
                    type="number"
                    required
                    min={NUMBER_LIMITS.token_budget_per_task!.min}
                    max={NUMBER_LIMITS.token_budget_per_task!.max}
                    value={divForm.token_budget_per_task}
                    onChange={(e) =>
                      setDivForm((f) => ({
                        ...f,
                        token_budget_per_task: e.target.value,
                      }))
                    }
                  />
                </label>
                <label className="form-field">
                  <span className="lbl">Max concurrent / room</span>
                  <input
                    type="number"
                    required
                    min={NUMBER_LIMITS.max_concurrent_tasks_per_room!.min}
                    max={NUMBER_LIMITS.max_concurrent_tasks_per_room!.max}
                    value={divForm.max_concurrent_tasks_per_room}
                    onChange={(e) =>
                      setDivForm((f) => ({
                        ...f,
                        max_concurrent_tasks_per_room: e.target.value,
                      }))
                    }
                  />
                </label>
              </div>
              <label className="lbl" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <input
                  type="checkbox"
                  checked={divForm.allow_cross_division_rooms}
                  onChange={(e) =>
                    setDivForm((f) => ({
                      ...f,
                      allow_cross_division_rooms: e.target.checked,
                    }))
                  }
                />
                Allow cross-division private rooms
              </label>
            </form>
            <div className="admin-modal-foot">
              <Button variant="outline" onClick={() => setEditDiv(null)}>
                Cancel
              </Button>
              <Button type="submit" form="div-edit-form" variant="accent" disabled={savingDiv}>
                {savingDiv ? "Saving…" : "Save division"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Create Division Space Modal */}
      {createSpaceDiv && (
        <div
          className="overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Create division space"
          onClick={() => setCreateSpaceDiv(null)}
        >
          <div className="admin-modal" onClick={(e) => e.stopPropagation()}>
            <div className="admin-modal-head">
              <h2>New Space in {createSpaceDiv.display_name}</h2>
              <Button size="icon" variant="ghost" onClick={() => setCreateSpaceDiv(null)}>
                <X size={15} />
              </Button>
            </div>
            <form
              id="create-div-space-form"
              className="admin-modal-body"
              onSubmit={(e) => void submitCreateSpace(e)}
            >
              <label className="form-field">
                <span className="lbl">Space name *</span>
                <input
                  required
                  value={spaceForm.name}
                  onChange={(e) => setSpaceForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="e.g. Credit Special Situations"
                />
              </label>
              <label className="form-field">
                <span className="lbl">
                  Admission DNF groups (comma = AND, semicolon = OR)
                </span>
                <input
                  value={spaceForm.admission}
                  onChange={(e) => setSpaceForm((f) => ({ ...f, admission: e.target.value }))}
                  placeholder="credit, analysts ; credit-md"
                />
              </label>
              <div className="form-row-2">
                <label className="form-field">
                  <span className="lbl">Information barriers (comma-separated)</span>
                  <input
                    value={spaceForm.barriers}
                    onChange={(e) => setSpaceForm((f) => ({ ...f, barriers: e.target.value }))}
                    placeholder="wall-ibd"
                  />
                </label>
                <label className="form-field">
                  <span className="lbl">Label mode</span>
                  <select
                    value={spaceForm.label_mode}
                    onChange={(e) =>
                      setSpaceForm((f) => ({ ...f, label_mode: e.target.value as any }))
                    }
                  >
                    <option value="per_person">per_person</option>
                    <option value="strict">strict</option>
                  </select>
                </label>
              </div>
            </form>
            <div className="admin-modal-foot">
              <Button variant="outline" onClick={() => setCreateSpaceDiv(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                form="create-div-space-form"
                variant="accent"
                disabled={creatingSpace}
              >
                {creatingSpace ? "Creating…" : "Create space"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Space Admission Modal */}
      {admSpace && (
        <div
          className="overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Edit space admission"
          onClick={() => setAdmSpace(null)}
        >
          <div className="admin-modal" onClick={(e) => e.stopPropagation()}>
            <div className="admin-modal-head">
              <h2>Admission &amp; Barriers · {admSpace.name}</h2>
              <Button size="icon" variant="ghost" onClick={() => setAdmSpace(null)}>
                <X size={15} />
              </Button>
            </div>
            <form
              id="adm-edit-form"
              className="admin-modal-body"
              onSubmit={(e) => void applyAdmission(e)}
            >
              <label className="form-field">
                <span className="lbl">Admission DNF (comma = AND, semicolon = OR)</span>
                <input
                  value={admInput}
                  onChange={(e) => {
                    setAdmInput(e.target.value);
                    setAdmPreview(null);
                  }}
                />
              </label>
              <div className="form-row-2">
                <label className="form-field">
                  <span className="lbl">Barriers (comma-separated)</span>
                  <input
                    value={admBarriers}
                    onChange={(e) => {
                      setAdmBarriers(e.target.value);
                      setAdmPreview(null);
                    }}
                  />
                </label>
                <label className="form-field">
                  <span className="lbl">Label mode</span>
                  <select
                    value={admMode}
                    onChange={(e) => {
                      setAdmMode(e.target.value as any);
                      setAdmPreview(null);
                    }}
                  >
                    <option value="per_person">per_person</option>
                    <option value="strict">strict</option>
                  </select>
                </label>
              </div>

              {admPreview && (
                <div className="admin-preview-box">
                  <strong>Dry-run impact preview:</strong> {admPreview.current_members} current
                  member(s) · <b>{admPreview.would_remove_count}</b> would be removed ·{" "}
                  <b>{admPreview.running_tasks_to_cancel}</b> running task(s) cancelled · permitted
                  labels: {admPreview.permitted_labels_before} → {admPreview.permitted_labels_after}.
                </div>
              )}
            </form>
            <div className="admin-modal-foot">
              <Button variant="outline" onClick={() => setAdmSpace(null)}>
                Cancel
              </Button>
              <Button
                variant="outline"
                disabled={admBusy}
                onClick={() => void previewAdmission()}
              >
                Dry-run impact
              </Button>
              <Button type="submit" form="adm-edit-form" variant="accent" disabled={admBusy}>
                Apply &amp; bump epoch
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
