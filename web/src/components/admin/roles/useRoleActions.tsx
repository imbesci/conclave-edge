import {
  type AccessRoles,
  type AccessRole,
  type RoleDraft,
  rolesApi,
  type Permission,
} from "@/lib/account/access";
import { confirmDialog } from "@/lib/interface/confirm";
import { cn } from "@/lib/utils";
import type { Dispatch, SetStateAction } from "react";
import { toast } from "sonner";
import { NEW, EMPTY, ROLE_ITEM_CLS } from "./roles-constants";
import { draftOf } from "./roles-helpers";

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
export function useRoleActions({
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
