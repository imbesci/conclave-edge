import { Copy, Lock, Plus, Search, Trash2, X } from "lucide-react";
import {
  type JSX,
  type Dispatch,
  type SetStateAction,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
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

const ROLE_ITEM_CLS =
  "flex min-h-8 cursor-pointer items-center justify-between gap-2 rounded-lg border-0 bg-transparent px-2.5 text-left text-[13px] text-[var(--soft)] hover:bg-[var(--hover)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--ring)] max-[820px]:border max-[820px]:border-[var(--line)] max-[820px]:bg-[var(--card)]";
const ROLE_INPUT_CLS =
  "block w-[calc(100%+20px)] -ml-2.5 rounded-lg border border-transparent bg-transparent px-[9px] text-[var(--text)] hover:border-[var(--line)] focus:border-[var(--ring)] focus:bg-[var(--card)] focus:outline-none";

type Props = { me: string; divisions: Division[] };

type UseRoleActionsOptions = {
  data: AccessRoles;
  load: () => Promise<AccessRoles | null>;
  setOpenId: Dispatch<SetStateAction<string>>;
  role: AccessRole | undefined;
  isNew: boolean;
  draft: RoleDraft;
  setDraft: Dispatch<SetStateAction<RoleDraft>>;
  changed: boolean;
  setSaving: Dispatch<SetStateAction<boolean>>;
};

function useRoleActions({
  data,
  load,
  setOpenId,
  role,
  isNew,
  draft,
  setDraft,
  changed,
  setSaving,
}: UseRoleActionsOptions) {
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
      body: n
        ? `${n === 1 ? "1 person loses" : `${n} people lose`} what it allows right away.`
        : "Nobody has this role.",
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
    setDraft((d) => ({
      ...d,
      permissions: on ? [...d.permissions, p] : d.permissions.filter((x) => x !== p),
    }));
  const listItem = (r: AccessRole) => {
    const active = !isNew && r.role_id === role?.role_id;
    return (
      <button
        key={r.role_id}
        type="button"
        className={cn(ROLE_ITEM_CLS, active && "!bg-[var(--selected)] font-medium !text-[var(--text)]")}
        aria-current={active ? "true" : undefined}
        onClick={() => void open(r.role_id)}
      >
        <span className="truncate">{r.name}</span>
        <span
          className="text-[12px] font-normal tabular-nums text-[var(--muted-text)]"
          title={`${r.members.length} with this role`}
        >
          {r.members.length || ""}
        </span>
      </button>
    );
  };
  return { open, save, remove, toggle, listItem };
}

type RoleListProps = {
  data: AccessRoles;
  isNew: boolean;
  draft: RoleDraft;
  open: (next: string, start?: RoleDraft) => Promise<void>;
  listItem: (r: AccessRole) => JSX.Element;
  own: AccessRole[];
};

function RoleList({ data, isNew, draft, open, listItem, own }: RoleListProps) {
  return (
    <nav
      className="sticky top-4 flex flex-col gap-px max-[820px]:static max-[820px]:flex-row max-[820px]:flex-wrap max-[820px]:gap-1.5"
      aria-label="Roles"
    >
      <div className="flex min-h-7 items-center justify-between pl-2.5 pr-1 text-[12px] font-medium text-[var(--muted-text)] max-[820px]:hidden">
        <span>Built in</span>
      </div>
      {data.roles.filter((r) => r.built_in).map(listItem)}
      <div
        className={cn(
          "mt-3.5 flex min-h-7 items-center justify-between pl-2.5 pr-1 text-[12px] font-medium text-[var(--muted-text)] max-[820px]:order-1 max-[820px]:m-0 max-[820px]:min-h-0 max-[820px]:px-1",
          !data.can_create && "max-[820px]:hidden",
        )}
      >
        <span className="max-[820px]:hidden">Your roles</span>
        {data.can_create && (
          <button
            type="button"
            className="icon-tiny"
            title="New role"
            aria-label="New role"
            onClick={() => void open(NEW)}
          >
            <Plus size={14} />
          </button>
        )}
      </div>
      {own.map(listItem)}
      {isNew && (
        <div className={cn(ROLE_ITEM_CLS, "!bg-[var(--selected)] font-medium !text-[var(--text)]")}>
          <span className="truncate">{draft.name.trim() || "New role"}</span>
        </div>
      )}
      {!own.length && !isNew && (
        <p className="m-0 px-2.5 py-1 text-[12.5px] text-[var(--muted-text)] max-[820px]:hidden">
          None yet.{" "}
          {data.can_create && (
            <button type="button" className="link-btn" onClick={() => void open(NEW)}>
              Make one
            </button>
          )}
        </p>
      )}
    </nav>
  );
}

type RoleHeaderProps = {
  data: AccessRoles;
  role: AccessRole | undefined;
  isNew: boolean;
  draft: RoleDraft;
  setDraft: Dispatch<SetStateAction<RoleDraft>>;
  editable: boolean;
  open: (next: string, start?: RoleDraft) => Promise<void>;
  remove: () => Promise<void>;
};

function RoleHeader({ data, role, isNew, draft, setDraft, editable, open, remove }: RoleHeaderProps) {
  return (
    <header className="flex items-start justify-between gap-4">
      {editable ? (
        <div className="min-w-0 flex-1">
          <input
            className={cn(ROLE_INPUT_CLS, "h-8 text-[17px] font-semibold tracking-[-0.015em]")}
            aria-label="Role name"
            placeholder="Role name"
            maxLength={60}
            autoFocus={isNew}
            value={draft.name}
            onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
          />
          <input
            className={cn(ROLE_INPUT_CLS, "h-7 text-[13px] text-[var(--soft)]")}
            aria-label="What it is for"
            placeholder="What it is for"
            maxLength={200}
            value={draft.description}
            onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
          />
        </div>
      ) : (
        <div className="min-w-0 flex-1">
          <h2 className="m-0 text-[17px] font-semibold leading-7 tracking-[-0.015em]">{role!.name}</h2>
          <p className="m-0 text-[13px] leading-normal text-[var(--muted-text)]">{role!.description}</p>
        </div>
      )}
      {!isNew && (
        <div className="flex flex-none gap-1">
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
            <Button
              variant="ghost"
              size="icon"
              title="Delete role"
              aria-label="Delete role"
              onClick={() => void remove()}
            >
              <Trash2 size={14} />
            </Button>
          )}
        </div>
      )}
    </header>
  );
}

type RolePermissionsSectionProps = {
  data: AccessRoles;
  role: AccessRole | undefined;
  draft: RoleDraft;
  setDraft: Dispatch<SetStateAction<RoleDraft>>;
  groups: [string, PermissionInfo[]][];
  editable: boolean;
  toggle: (p: Permission, on: boolean) => void;
};

function RolePermissionsSection({
  data,
  role,
  draft,
  setDraft,
  groups,
  editable,
  toggle,
}: RolePermissionsSectionProps) {
  return (
    <section className="page-sec">
      <div className="page-sec-head">
        <h3 className="page-sec-title">What it allows</h3>
        {!editable && (
          <span className="lbl inline-flex items-center gap-1.5">
            <Lock size={12} />
            {role!.built_in
              ? data.can_create
                ? "Built in. Copy it to change it."
                : "Built in"
              : data.can_create
                ? "It allows things you can’t do yourself."
                : "Only people who manage roles can change it."}
          </span>
        )}
      </div>
      <div className="rounded-xl border border-[var(--line)] bg-[var(--card)] divide-y divide-[var(--line)]">
        {groups.map(([name, items]) => {
          const may = items.filter((p) => data.held.includes(p.id));
          const on = may.filter((p) => draft.permissions.includes(p.id));
          return (
            <fieldset key={name} className="m-0 block min-w-0 border-0 px-2 pb-2 pt-2.5">
              <legend className="float-left flex w-full items-center justify-between px-2 pb-1 text-[12px] font-medium text-[var(--muted-text)]">
                <span>{name}</span>
                {editable && may.length > 1 && (
                  <button
                    type="button"
                    className="link-btn text-[12px]"
                    onClick={() =>
                      setDraft((d) => {
                        const rest = d.permissions.filter((x) => !may.some((p) => p.id === x));
                        return {
                          ...d,
                          permissions: on.length === may.length ? rest : [...rest, ...may.map((p) => p.id)],
                        };
                      })
                    }
                  >
                    {on.length === may.length ? "None" : "All"}
                  </button>
                )}
              </legend>
              {items.map((p) => {
                const held = data.held.includes(p.id);
                const locked = !editable || !held;
                return (
                  <label
                    key={p.id}
                    className={cn(
                      "clear-both grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-2.5 rounded-lg px-2 py-[7px]",
                      locked ? "cursor-default" : "cursor-pointer hover:bg-[var(--hover)]",
                    )}
                    title={editable && !held ? "You can only give what you may do yourself" : undefined}
                  >
                    <input
                      type="checkbox"
                      className="mt-0.5 h-[15px] w-[15px]"
                      checked={draft.permissions.includes(p.id)}
                      disabled={locked}
                      onChange={(e) => toggle(p.id, e.target.checked)}
                    />
                    <span>
                      <strong className="block text-[13px] font-medium">{p.name}</strong>
                      <small className="block text-[12.5px] leading-[1.45] text-[var(--muted-text)]">
                        {p.detail}
                      </small>
                    </span>
                    {p.per_division && (
                      <em
                        className="self-center whitespace-nowrap text-[12px] not-italic text-[var(--muted-text)] max-[520px]:hidden"
                        title="Can be given for one division"
                      >
                        Per division
                      </em>
                    )}
                  </label>
                );
              })}
            </fieldset>
          );
        })}
      </div>
    </section>
  );
}

export function AdminRolesTab({ me, divisions }: Props) {
  const loaded = useRef(false);
  const [data, setData] = useState<AccessRoles | null>(null);
  const [problem, setProblem] = useState("");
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
  const [openId, setOpenId] = useState<string>("");
  const role = data?.roles.find((r) => r.role_id === openId) ?? (openId === NEW ? undefined : data?.roles[0]);
  const isNew = openId === NEW;
  const [draft, setDraft] = useState<RoleDraft>(EMPTY);
  useEffect(() => {
    if (!isNew && role) setDraft(draftOf(role));
  }, [role?.role_id, isNew]);
  const groups = useMemo(() => {
    const out = new Map<string, PermissionInfo[]>();
    for (const p of data?.catalog ?? []) out.set(p.group, [...(out.get(p.group) ?? []), p]);
    return [...out];
  }, [data]);
  const changed = isNew ? !sameDraft(draft, EMPTY) : Boolean(role && !sameDraft(draft, draftOf(role)));
  const unsaved = useRef<string | null>(null);
  unsaved.current = changed
    ? `Your changes to the role “${draft.name.trim() || "New role"}” aren’t saved.`
    : null;
  useEffect(() => registerUnsavedSource(() => unsaved.current), []);
  const [saving, setSaving] = useState(false);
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
  const { open, save, remove, toggle, listItem } = useRoleActions({
    data,
    load,
    setOpenId,
    role,
    isNew,
    draft,
    setDraft,
    changed,
    setSaving,
  });
  const own = data.roles.filter((r) => !r.built_in);
  return (
    <div
      className="grid grid-cols-[208px_minmax(0,1fr)] items-start gap-8 max-[820px]:grid-cols-1 max-[820px]:gap-5"
      data-testid="conclave-admin-roles-tab"
    >
      <RoleList data={data} isNew={isNew} draft={draft} open={open} listItem={listItem} own={own} />

      {(role || isNew) && (
        <div className="flex min-w-0 flex-col gap-6 [&_.page-sec+.page-sec]:mt-0">
          <RoleHeader
            data={data}
            role={role}
            isNew={isNew}
            draft={draft}
            setDraft={setDraft}
            editable={editable}
            open={open}
            remove={remove}
          />

          {!isNew && <RolePeople me={me} role={role!} divisions={divisions} onChanged={load} />}

          <RolePermissionsSection
            data={data}
            role={role}
            draft={draft}
            setDraft={setDraft}
            groups={groups}
            editable={editable}
            toggle={toggle}
          />

          {editable && (changed || isNew) && (
            <div className="sticky bottom-4 flex items-center gap-2 rounded-xl border border-[var(--line-strong)] bg-[var(--popover)] py-2 pl-4 pr-2 shadow-[var(--shadow-float)]">
              <span className="lbl mr-auto">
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

type RolePeopleSectionProps = {
  me: string;
  role: AccessRole;
  divisions: Division[];
  oneDivision: boolean;
  setScope: Dispatch<SetStateAction<string>>;
  chosen: string;
  query: string;
  setQuery: Dispatch<SetStateAction<string>>;
  found: Person[];
  at: number;
  setAt: Dispatch<SetStateAction<number>>;
  divisionName: (id: string) => string;
  busy: boolean;
  give: (p: Person) => void;
  take: (m: AccessRole["members"][number]) => Promise<void>;
};

function RolePeopleSection({
  me,
  role,
  divisions,
  oneDivision,
  setScope,
  chosen,
  query,
  setQuery,
  found,
  at,
  setAt,
  divisionName,
  busy,
  give,
  take,
}: RolePeopleSectionProps) {
  return (
    <section className="page-sec">
      <div className="page-sec-head">
        <h3 className="page-sec-title">People</h3>
      </div>
      <div className="row-list">
        {role.members.map((m) => (
          <div
            key={`${m.principal_id} ${m.scope_id}`}
            className="list-row grid min-h-[44px] grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-2.5 !py-1.5 text-[13px]"
          >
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
          <div className="list-row flex items-center gap-2 !py-2 max-[520px]:flex-wrap">
            <div
              className="page-search flex-1 max-[520px]:max-w-none max-[520px]:flex-[1_0_100%]"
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
                <div
                  className="absolute left-0 right-0 top-[calc(100%+4px)] z-20 rounded-[10px] border border-[var(--line)] bg-[var(--popover)] p-1 shadow-[var(--shadow-float)]"
                  id="role-found"
                  role="listbox"
                >
                  {found.map((p, i) => {
                    const has = role.members.some(
                      (m) => m.principal_id === p.principal_id && m.scope_id === chosen,
                    );
                    return (
                      <button
                        key={p.principal_id}
                        type="button"
                        role="option"
                        aria-selected={i === at}
                        className={cn(
                          "flex min-h-9 w-full cursor-pointer items-center gap-2.5 rounded-[7px] border-0 bg-transparent px-2 text-left text-[13px] text-[var(--text)] disabled:cursor-default disabled:opacity-55",
                          i === at && "bg-[var(--hover)]",
                        )}
                        disabled={has || busy}
                        onMouseDown={(e) => e.preventDefault()}
                        onMouseEnter={() => setAt(i)}
                        onClick={() => give(p)}
                      >
                        <Avatar pid={p.principal_id} name={p.display_name} />
                        <span className="truncate">{p.display_name}</span>
                        {has && <span className="lbl ml-auto">Has it</span>}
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
  const [scope, setScope] = useState(FIRM);
  const chosen = role.firm_only
    ? FIRM
    : scope === FIRM && oneDivision
      ? (divisions[0]?.division_id ?? "")
      : scope;
  const [query, setQuery] = useState("");
  useEffect(() => {
    setQuery("");
    setScope(FIRM);
  }, [role.role_id]);
  const [found, setFound] = useState<Person[]>([]);
  const [at, setAt] = useState(0);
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
  const [busy, setBusy] = useState(false);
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
    <RolePeopleSection
      me={me}
      role={role}
      divisions={divisions}
      oneDivision={oneDivision}
      setScope={setScope}
      chosen={chosen}
      query={query}
      setQuery={setQuery}
      found={found}
      at={at}
      setAt={setAt}
      divisionName={divisionName}
      busy={busy}
      give={give}
      take={take}
    />
  );
}
