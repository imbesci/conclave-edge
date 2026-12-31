import type { AccessRoles, AccessRole, RoleDraft, PermissionInfo, Permission } from "@/lib/account/access";
import { cn } from "@/lib/utils";
import { Lock } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";

type RolePermissionsSectionProps = {
  data: AccessRoles;
  role: AccessRole | undefined;
  draft: RoleDraft;
  setDraft: Dispatch<SetStateAction<RoleDraft>>;
  groups: [string, PermissionInfo[]][];
  editable: boolean;
  toggle: (p: Permission, on: boolean) => void;
};
export function RolePermissionsSection({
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
