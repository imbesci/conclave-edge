import { Button } from "@/components/ui/Button";
import type { AccessRoles, AccessRole, RoleDraft } from "@/lib/account/access";
import { cn } from "@/lib/utils";
import { Copy, Trash2 } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { NEW } from "./roles-constants";

export const ROLE_INPUT_CLS =
  "block w-[calc(100%+20px)] -ml-2.5 rounded-lg border border-transparent bg-transparent px-[9px] text-[var(--text)] hover:border-[var(--line)] focus:border-[var(--ring)] focus:bg-[var(--card)] focus:outline-none";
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
export function RoleHeader({ data, role, isNew, draft, setDraft, editable, open, remove }: RoleHeaderProps) {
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
