import { Copy, Lock, Plus, Search, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import {
  rolesApi,
  type AccessRole,
  type AccessRoles,
  type Permission,
  type PermissionInfo,
  type RoleDraft,
} from "@/lib/access";
import { api, type Division, type Person } from "@/lib/api";
import { confirmDialog } from "@/lib/confirm";
import { registerUnsavedSource } from "@/lib/unsaved-guard";
import { cn } from "@/lib/utils";
import { Avatar, Button } from "../ui/primitives";
import "./roles.css";

const NEW = "new";
const EMPTY: RoleDraft = { name: "", description: "", permissions: [] };
const FIRM = "*";

const draftOf = (r: AccessRole): RoleDraft => ({
  name: r.name,
  description: r.description,
  permissions: r.permissions,
});
const sameDraft = (a: RoleDraft, b: RoleDraft) =>
  a.name.trim() === b.name.trim() &&
  a.description.trim() === b.description.trim() &&
  [...a.permissions].sort().join() === [...b.permissions].sort().join();

type Props = { me: string; divisions: Division[] };

/** Who may do what: a list of roles, and what the open one allows and who has it. */
export function AdminRolesTab({ me, divisions }: Props) {
  const [data, setData] = useState<AccessRoles | null>(null);
  const [problem, setProblem] = useState("");
  const [openId, setOpenId] = useState<string>("");
  const [draft, setDraft] = useState<RoleDraft>(EMPTY);
  const [saving, setSaving] = useState(false);

  const loaded = useRef(false);

  const load = useCallback(async () => {
    try {
      const next = await rolesApi.all();
      loaded.current = true;
      setData(next);
      setProblem("");
      return next;
    } catch (err) {
      setProblem((err as Error).message);
      if (loaded.current) toast.error(`The list may be out of date: ${(err as Error).message}`);
      return null;
    }
  }, []);
  useEffect(() => void load(), [load]);

  const role = data?.roles.find((r) => r.role_id === openId) ?? (openId === NEW ? undefined : data?.roles[0]);
  const isNew = openId === NEW;
  useEffect(() => {
    if (!isNew && role) setDraft(draftOf(role));
    // A role that was saved comes back the same; only opening another one starts over.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role?.role_id, isNew]);

  const groups = useMemo(() => {
    const out = new Map<string, PermissionInfo[]>();
    for (const p of data?.catalog ?? []) out.set(p.group, [...(out.get(p.group) ?? []), p]);
    return [...out];
  }, [data]);

  const changed = isNew ? !sameDraft(draft, EMPTY) : Boolean(role && !sameDraft(draft, draftOf(role)));
  const unsaved = useRef<string | null>(null);
  unsaved.current = changed ? `Your changes to the role “${draft.name.trim() || "New role"}” aren’t saved.` : null;
  useEffect(() => registerUnsavedSource(() => unsaved.current), []);

  if (!data)
    return problem ? (
      <div className="page-empty" role="alert">
        <h2>Roles didn’t load</h2>
        <p>{problem}</p>
        <Button onClick={() => void load()}>Try again</Button>
      </div>
    ) : (
      <div className="lbl">Loading…</div>
    );

  const editable = isNew || Boolean(role?.can_edit);

  const open = async (next: string, start?: RoleDraft) => {
    if (
      changed &&
      !(await confirmDialog({
        title: `Leave “${draft.name.trim() || "New role"}” without saving?`,
        body: "Your changes to it will be lost.",
        confirm: "Leave",
        danger: true,
      }))
    )
      return;
    setOpenId(next);
    if (next === NEW) setDraft(start ?? EMPTY);
    else {
      const r = data.roles.find((x) => x.role_id === next);
      if (r) setDraft(draftOf(r));
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      const body = { ...draft, name: draft.name.trim(), description: draft.description.trim() };
      const saved = isNew ? await rolesApi.create(body) : await rolesApi.save(role!.role_id, body);
      await load();
      setDraft(body);
      setOpenId(saved.role_id);
      toast.success(isNew ? `Made “${body.name}”. Add people to it next.` : `Saved “${body.name}”`);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!role) return;
    const n = role.members.length;
    const yes = await confirmDialog({
      title: `Delete “${role.name}”?`,
      body: n ? `${n === 1 ? "1 person loses" : `${n} people lose`} what it allows right away.` : "Nobody has this role.",
      confirm: "Delete role",
      danger: true,
    });
    if (!yes) return;
    try {
      await rolesApi.remove(role.role_id);
      setOpenId("");
      await load();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const toggle = (p: Permission, on: boolean) =>
    setDraft((d) => ({ ...d, permissions: on ? [...d.permissions, p] : d.permissions.filter((x) => x !== p) }));

  const listItem = (r: AccessRole) => (
    <button
      key={r.role_id}
      type="button"
      className={cn("role-item", !isNew && r.role_id === role?.role_id && "on")}
      aria-current={!isNew && r.role_id === role?.role_id ? "true" : undefined}
      onClick={() => void open(r.role_id)}
    >
      <span className="truncate">{r.name}</span>
      <span className="role-count" title={`${r.members.length} with this role`}>
        {r.members.length || ""}
      </span>
    </button>
  );
  const own = data.roles.filter((r) => !r.built_in);

  return (
    <div className="roles" data-testid="conclave-admin-roles-tab">
      <nav className="role-list" aria-label="Roles">
        <div className="role-list-head">
          <span>Built in</span>
        </div>
        {data.roles.filter((r) => r.built_in).map(listItem)}
        <div className="role-list-head">
          <span>Your roles</span>
          {data.can_create && (
            <button type="button" className="icon-tiny" title="New role" aria-label="New role" onClick={() => void open(NEW)}>
              <Plus size={14} />
            </button>
          )}
        </div>
        {own.map(listItem)}
        {isNew && (
          <div className="role-item on">
            <span className="truncate">{draft.name.trim() || "New role"}</span>
          </div>
        )}
        {!own.length && !isNew && (
          <p className="role-none">
            None yet.{" "}
            {data.can_create && (
              <button type="button" className="link-btn" onClick={() => void open(NEW)}>
                Make one
              </button>
            )}
          </p>
        )}
      </nav>

      {(role || isNew) && (
        <div className="role-detail">
          <header className="role-head">
            {editable ? (
              <div className="role-name">
                <input
                  className="role-title-input"
                  aria-label="Role name"
                  placeholder="Role name"
                  maxLength={60}
                  autoFocus={isNew}
                  value={draft.name}
                  onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                />
                <input
                  className="role-desc-input"
                  aria-label="What it is for"
                  placeholder="What it is for"
                  maxLength={200}
                  value={draft.description}
                  onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
                />
              </div>
            ) : (
              <div className="role-name">
                <h2>{role!.name}</h2>
                <p>{role!.description}</p>
              </div>
            )}
            {!isNew && (
              <div className="role-acts">
                {data.can_create && (
                  <Button
                    variant="ghost"
                    onClick={() =>
                      void open(NEW, {
                        name: `${role!.name} (copy)`.slice(0, 60),
                        description: role!.description,
                        permissions: role!.permissions.filter((p) => data.held.includes(p)),
                      })
                    }
                  >
                    <Copy size={14} /> Copy
                  </Button>
                )}
                {role!.can_edit && (
                  <Button variant="ghost" size="icon" title="Delete role" aria-label="Delete role" onClick={() => void remove()}>
                    <Trash2 size={14} />
                  </Button>
                )}
              </div>
            )}
          </header>

          {!isNew && <RolePeople me={me} role={role!} divisions={divisions} onChanged={load} />}

          <section className="page-sec">
            <div className="page-sec-head">
              <h3 className="page-sec-title">What it allows</h3>
              {!editable && (
                <span className="lbl role-locked">
                  <Lock size={12} />
                  {role!.built_in
                    ? data.can_create ? "Built in. Copy it to change it." : "Built in"
                    : data.can_create
                      ? "It allows things you can’t do yourself."
                      : "Only people who manage roles can change it."}
                </span>
              )}
            </div>
            <div className="perm-groups">
              {groups.map(([name, items]) => {
                const may = items.filter((p) => data.held.includes(p.id));
                const on = may.filter((p) => draft.permissions.includes(p.id));
                return (
                  <fieldset key={name} className="perm-group">
                    <legend>
                      <span>{name}</span>
                      {editable && may.length > 1 && (
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() =>
                            setDraft((d) => {
                              const rest = d.permissions.filter((x) => !may.some((p) => p.id === x));
                              return { ...d, permissions: on.length === may.length ? rest : [...rest, ...may.map((p) => p.id)] };
                            })
                          }
                        >
                          {on.length === may.length ? "None" : "All"}
                        </button>
                      )}
                    </legend>
                    {items.map((p) => {
                      const held = data.held.includes(p.id);
                      return (
                        <label
                          key={p.id}
                          className={cn("perm", (!editable || !held) && "is-locked")}
                          title={editable && !held ? "You can only give what you may do yourself" : undefined}
                        >
                          <input
                            type="checkbox"
                            checked={draft.permissions.includes(p.id)}
                            disabled={!editable || !held}
                            onChange={(e) => toggle(p.id, e.target.checked)}
                          />
                          <span>
                            <strong>{p.name}</strong>
                            <small>{p.detail}</small>
                          </span>
                          {p.per_division && <em title="Can be given for one division">Per division</em>}
                        </label>
                      );
                    })}
                  </fieldset>
                );
              })}
            </div>
          </section>

          {editable && (changed || isNew) && (
            <div className="role-save">
              <span className="lbl">
                {draft.permissions.length === 1 ? "1 permission" : `${draft.permissions.length} permissions`}
              </span>
              <Button
                variant="ghost"
                onClick={() => {
                  if (isNew) setOpenId("");
                  setDraft(!isNew && role ? draftOf(role) : EMPTY);
                }}
              >
                Cancel
              </Button>
              <Button
                variant="accent"
                disabled={saving || draft.name.trim().length < 2 || !draft.permissions.length}
                onClick={() => void save()}
              >
                {saving ? "Saving…" : isNew ? "Make role" : "Save"}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function RolePeople({
  me,
  role,
  divisions,
  onChanged,
}: {
  me: string;
  role: AccessRole;
  divisions: Division[];
  onChanged: () => Promise<unknown>;
}) {
  const oneDivision = role.role_id === "division_admin";
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Person[]>([]);
  const [at, setAt] = useState(0);
  const [scope, setScope] = useState(FIRM);
  const [busy, setBusy] = useState(false);
  const chosen = role.firm_only ? FIRM : scope === FIRM && oneDivision ? (divisions[0]?.division_id ?? "") : scope;

  useEffect(() => {
    setQuery("");
    setScope(FIRM);
  }, [role.role_id]);
  useEffect(() => {
    const q = query.trim();
    if (!q) return setFound([]);
    let current = true;
    const timer = window.setTimeout(() => {
      api
        .people(q)
        .then((list) => {
          if (!current) return;
          setFound(list.filter((p) => p.principal_id !== me).slice(0, 6));
          setAt(0);
        })
        .catch(() => undefined);
    }, 140);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [query, me]);

  const divisionName = (id: string) => divisions.find((d) => d.division_id === id)?.display_name ?? id;
  const act = async (what: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await what();
      await onChanged();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const give = (p: Person) => {
    setQuery("");
    void act(() => rolesApi.give(role.role_id, p.principal_id, chosen));
  };
  const take = async (m: AccessRole["members"][number]) => {
    const where = m.scope_id === FIRM ? "" : ` in ${divisionName(m.scope_id)}`;
    if (
      await confirmDialog({
        title: `Take “${role.name}” from ${m.display_name}?`,
        body: `They can no longer do what it allows${where}, starting now.`,
        confirm: "Take away",
        danger: true,
      })
    )
      await act(() => rolesApi.take(role.role_id, m.principal_id, m.scope_id));
  };

  return (
    <section className="page-sec">
      <div className="page-sec-head">
        <h3 className="page-sec-title">People</h3>
      </div>
      <div className="row-list role-people">
        {role.members.map((m) => (
          <div key={`${m.principal_id} ${m.scope_id}`} className="list-row role-person">
            <Avatar pid={m.principal_id} name={m.display_name} />
            <span className="truncate">
              {m.display_name}
              {m.principal_id === me && <span className="lbl"> (you)</span>}
            </span>
            <span className="lbl">{m.scope_id === FIRM ? "Whole firm" : divisionName(m.scope_id)}</span>
            {role.can_give && (
              <button
                type="button"
                className="icon-tiny"
                title="Take away"
                aria-label={`Take ${role.name} from ${m.display_name}`}
                disabled={busy}
                onClick={() => void take(m)}
              >
                <X size={14} />
              </button>
            )}
          </div>
        ))}
        {!role.members.length && !role.can_give && <div className="list-row lbl">Nobody has this role.</div>}
        {role.can_give && (
          <div className="list-row role-add">
            <div
              className="page-search"
              onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setQuery("")}
            >
              <Search size={14} />
              <input
                role="combobox"
                aria-expanded={found.length > 0}
                aria-controls="role-found"
                aria-label={`Give ${role.name} to`}
                placeholder="Add someone…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setQuery("");
                  else if (e.key === "Enter" && found[at]) give(found[at]!);
                  else if (e.key === "ArrowDown") setAt((i) => Math.min(i + 1, found.length - 1));
                  else if (e.key === "ArrowUp") setAt((i) => Math.max(i - 1, 0));
                  else return;
                  e.preventDefault();
                }}
              />
              {found.length > 0 && (
                <div className="role-found" id="role-found" role="listbox">
                  {found.map((p, i) => {
                    const has = role.members.some((m) => m.principal_id === p.principal_id && m.scope_id === chosen);
                    return (
                      <button
                        key={p.principal_id}
                        type="button"
                        role="option"
                        aria-selected={i === at}
                        className={cn(i === at && "on")}
                        disabled={has || busy}
                        onMouseDown={(e) => e.preventDefault()} // the field keeps the focus, so the list stays for the click
                        onMouseEnter={() => setAt(i)}
                        onClick={() => give(p)}
                      >
                        <Avatar pid={p.principal_id} name={p.display_name} />
                        <span className="truncate">{p.display_name}</span>
                        {has && <span className="lbl">Has it</span>}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            {!role.firm_only && (
              <select aria-label="Where it applies" value={chosen} onChange={(e) => setScope(e.target.value)}>
                {!oneDivision && <option value={FIRM}>Whole firm</option>}
                {divisions.map((d) => (
                  <option key={d.division_id} value={d.division_id}>
                    {d.display_name}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
