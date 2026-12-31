import type { AccessRole, RoleDraft } from "@/lib/account/access";

export const draftOf = (r: AccessRole): RoleDraft => ({
  name: r.name,
  description: r.description,
  permissions: r.permissions,
});
