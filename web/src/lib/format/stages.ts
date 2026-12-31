import { humanToolName } from "@/lib/format/tools";

const STAGE_WORDS: Record<string, string> = {
  requester: "The person who asked",
  peer: "Another room member",
  space_member: "A room member",
  division_admin: "Division admin",
  compliance: "Compliance",
};

export function stageWords(
  stage: { role: string; role_name?: string; division_id?: string },
  roleName?: string,
): string {
  const who =
    stage.role === "access_role"
      ? stage.role_name || roleName || "Chosen role"
      : (STAGE_WORDS[stage.role] ?? stage.role);
  return stage.division_id && stage.division_id !== "*" ? `${who} (${stage.division_id})` : who;
}

export function formatApprovalAction(action?: string | null, tool?: string | null): string {
  const rawAction = (action || "").trim();
  const rawTool = (tool || "").trim();
  const effectiveTool = rawTool || (/^Run\s+([a-z0-9_]+\.[a-z0-9_]+)$/i.exec(rawAction)?.[1] ?? "");
  if (effectiveTool === "actions.email_send") {
    return 'Run tool "Email Send"';
  }
  if (effectiveTool) {
    if (!rawAction || /^Run\s+[a-z0-9_]+\.[a-z0-9_]+$/i.test(rawAction) || rawAction === effectiveTool) {
      return `Run tool "${humanToolName(effectiveTool)}"`;
    }
  }
  return rawAction || (effectiveTool ? `Run tool "${humanToolName(effectiveTool)}"` : "Approve action");
}
