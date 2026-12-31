function normMemoryText(text?: string | null): string {
  return (text || "")
    .replace(/[\u2026]+$/g, "")
    .replace(/\.{3,}$/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function isTitleDerivedFromBody(title?: string | null, body?: string | null): boolean {
  const nt = normMemoryText(title);
  const nb = normMemoryText(body);
  if (!nb) return true;
  if (!nt) return true;
  if (nt === nb) return true;
  return nt.length >= 16 && nb.startsWith(nt);
}

export function memoryScopeMeta(scope: string): {
  label: string;
  hint: string;
  variant: "accent" | "secondary" | "outline";
} {
  switch (scope) {
    case "personal":
      return { label: "Personal", hint: "Applies across all your personal chats", variant: "accent" };
    case "session":
      return { label: "This chat", hint: "Applies only in this session", variant: "outline" };
    case "shared":
      return { label: "Shared", hint: "Shared with you by a colleague", variant: "secondary" };
    case "space":
      return { label: "Room", hint: "Shared context for this room", variant: "secondary" };
    case "division":
      return { label: "Division", hint: "Division-wide team standard", variant: "accent" };
    default:
      return { label: scope, hint: "", variant: "outline" };
  }
}
