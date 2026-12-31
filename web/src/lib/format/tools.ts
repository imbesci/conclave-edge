export const SERVER_LABELS: Record<string, string> = {
  store1: "Store 1",
  docs: "Docs",
  room_files: "Room file",
  memory: "Pinned memory",
  crm: "Store 3",
  sandbox: "Sandbox",
  artifacts: "Artifact",
  grids: "Review grid",
  conclave: "Conclave",
  actions: "Actions",
};
const TOOL_FRIENDLY_NAMES: Record<string, string> = {
  "actions.email_send": "Email Send",
  "store1.search": "Search Warehouse Records",
  "store1.get": "Read Warehouse Record",
  "store1.aggregate": "Aggregate Warehouse Records",
  "store1.export": "Export Warehouse Data",
  "docs.search": "Search Research Library",
  "docs.read": "Read Research Document",
  "docs.export": "Export Research Documents",
  "room_files.search": "Search Room Files",
  "room_files.read": "Read Room File",
  "grids.list": "List Review Grids",
  "grids.read": "Read Review Grid",
  "conclave.find_work": "Search Your Rooms",
  "conclave.needs_me": "Check What Needs You",
  "conclave.start_session": "Start a Session",
  "conclave.copy_to_room": "Copy to Another Room",
  "conclave.create_grid": "Set up a Review Grid",
  "conclave.post_to_room": "Post to Another Room",
  "conclave.save_draft": "Save a Draft",
  "widgets.list": "Look at Your Home",
  "widgets.add": "Add a Widget to Home",
  "widgets.update": "Change a Widget",
  "conclave.confirm": "Ask for a Confirmation",
  "skills.load": "Load Conclave Skill",
  "crm.search": "Search Client Notes",
  "crm.get": "Read Client Note",
  "sandbox.acquire": "Start Sandbox",
  "sandbox.load_data": "Load Data into Sandbox",
  "sandbox.exec": "Run Sandbox Command",
  "sandbox.python": "Run Python Analysis",
  "sandbox.export": "Export Sandbox File",
  "sandbox.write_file": "Write Sandbox File",
  "sandbox.read_file": "Read Sandbox File",
  "sandbox.list_files": "List Sandbox Files",
  "sandbox.snapshot": "Snapshot Sandbox Workspace",
  "sandbox.office_inspect": "Inspect Office Document",
  "sandbox.office_preview_slides": "Preview PowerPoint Slides",
  "sandbox.office_export_html": "Extract Office Content",
  "sandbox.office_create": "Create Office Document",
  "sandbox.office_mutate": "Edit Office Document",
  "sandbox.render_deliverable": "Generate Office Deliverable",
  "sandbox.reset": "Start Fresh Python Session",
  "sandbox.release": "Release Sandbox",
  "artifacts.read": "Read Artifact",
  "artifacts.create": "Create Artifact",
  "artifacts.revise": "Revise Artifact",
  "questions.ask": "Ask a Question",
};

export function humanToolName(tool?: string | null): string {
  const t = (tool || "").trim();
  if (!t) return "Tool";
  if (TOOL_FRIENDLY_NAMES[t]) return TOOL_FRIENDLY_NAMES[t]!;
  if (t.endsWith(".*")) {
    const srv = t.slice(0, -2);
    const label = SERVER_LABELS[srv] ?? srv;
    return `All ${label} tools`;
  }
  if (t.startsWith("delegate.")) {
    const role = t.slice("delegate.".length);
    return `Delegate to ${role ? role[0]!.toUpperCase() + role.slice(1) : "Specialist"}`;
  }
  const leaf = t.includes(".") ? t.slice(t.indexOf(".") + 1) : t;
  return leaf
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}
export function toolCategory(
  tool?: string | null,
): "data" | "docs" | "sandbox" | "action" | "skill" | "delegate" | "artifact" {
  const t = (tool || "").toLowerCase();
  if (t.startsWith("store1.") || t.startsWith("crm.")) return "data";
  if (t.startsWith("docs.") || t.startsWith("room_files.")) return "docs";
  if (t.startsWith("sandbox.")) return "sandbox";
  if (t.startsWith("actions.")) return "action";
  if (t.startsWith("skills.")) return "skill";
  if (t.startsWith("delegate.")) return "delegate";
  return "artifact";
}
