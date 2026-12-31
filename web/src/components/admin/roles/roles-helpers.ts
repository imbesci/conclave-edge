import type { AccessRole, RoleDraft } from "@/lib/access";

export const draftOf = (r: AccessRole): RoleDraft => ({
  name: r.name,
  description: r.description,
  permissions: r.permissions,
});
