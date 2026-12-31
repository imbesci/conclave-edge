import type { RoleDraft } from "@/lib/account/access";

export const NEW = "new";
export const EMPTY: RoleDraft = { name: "", description: "", permissions: [] };
export const FIRM = "*";
export const ROLE_ITEM_CLS =
  "flex min-h-8 cursor-pointer items-center justify-between gap-2 rounded-lg border-0 bg-transparent px-2.5 text-left text-[13px] text-[var(--soft)] hover:bg-[var(--hover)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--ring)] max-[820px]:border max-[820px]:border-[var(--line)] max-[820px]:bg-[var(--card)]";
