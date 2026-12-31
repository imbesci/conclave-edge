import { Plus } from "lucide-react";
import {
  type Dispatch,
  type JSX,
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
  type PermissionInfo,
  type RoleDraft,
} from "@/lib/account/access";
import { type Division } from "@/lib/api";
import { registerUnsavedSource } from "@/lib/interface/unsaved-guard";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/Button";
import { NEW, EMPTY, ROLE_ITEM_CLS } from "./roles-constants";
import { draftOf } from "./roles-helpers";
import { RoleHeader } from "./RoleHeader";
import { useRoleActions } from "./useRoleActions";
import { RolePermissionsSection } from "./RolePermissionsSection";
import { RolePeople } from "./RolePeople";

const sameDraft = (a: RoleDraft, b: RoleDraft) =>
  a.name.trim() === b.name.trim() &&
  a.description.trim() === b.description.trim() &&
  [...a.permissions].sort().join() === [...b.permissions].sort().join();

type Props = { me: string; divisions: Division[] };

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

function useRoleDraft() {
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
  return { data, problem, load, setOpenId, role, isNew, draft, setDraft, groups, changed };
}

type RoleSaveBarProps = {
  setOpenId: Dispatch<SetStateAction<string>>;
  role: AccessRole | undefined;
  isNew: boolean;
  draft: RoleDraft;
  setDraft: Dispatch<SetStateAction<RoleDraft>>;
  saving: boolean;
  save: () => Promise<void>;
};

function RoleSaveBar({ setOpenId, role, isNew, draft, setDraft, saving, save }: RoleSaveBarProps) {
  return (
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
  );
}

export function AdminRolesTab({ me, divisions }: Props) {
  const { data, problem, load, setOpenId, role, isNew, draft, setDraft, groups, changed } = useRoleDraft();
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
            <RoleSaveBar
              setOpenId={setOpenId}
              role={role}
              isNew={isNew}
              draft={draft}
              setDraft={setDraft}
              saving={saving}
              save={save}
            />
          )}
        </div>
      )}
    </div>
  );
}
