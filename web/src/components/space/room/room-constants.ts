import type { AgentRole } from "../composer/composer-types";

export const SUBAGENT_ENDED = ["done", "failed", "cancelled"];
export const LASTING = ["title", "spawned_from_step_id", "queued_at", "started_at", "first_step_id"];
export const STARTERS: Record<
  "personal" | "private" | "division",
  { title: string; subtitle: string; role: AgentRole; prompt: string }[]
> = {
  personal: [
    {
      title: "Synthesize uploaded filings",
      subtitle: "Cross-check PDFs & spreadsheets with cited passages",
      role: "researcher",
      prompt:
        "Summarize the key financial highlights, risks, and open questions across the files and warehouse records available to me, citing each source.",
    },
    {
      title: "Run sandbox sensitivity model",
      subtitle: "Build a Python scenario table & interactive chart",
      role: "analyst",
      prompt:
        "Using the Python sandbox, build a base / downside / upside sensitivity table and render a comparison chart artifact.",
    },
    {
      title: "Draft executive memo",
      subtitle: "Create a structured DOCX brief ready for review",
      role: "lead",
      prompt:
        "Draft an executive decision memo covering thesis, key metrics, downside risks, and recommended next steps with citations.",
    },
  ],
  private: [
    {
      title: "Room deal briefing",
      subtitle: "Pull warehouse & research facts cleared for every member",
      role: "researcher",
      prompt:
        "Compile a briefing using only sources permitted for everyone in this space, highlighting key exposures and open risks.",
    },
    {
      title: "Model & chart in sandbox",
      subtitle: "Produce shareable interactive charts or Excel workbooks",
      role: "analyst",
      prompt:
        "Analyze our uploaded room files in the Python sandbox and generate an interactive chart artifact.",
    },
    {
      title: "Audit claims & citations",
      subtitle: "Verify numbers against live sources before sharing",
      role: "reviewer",
      prompt:
        "Audit our pinned notes and latest files for unsupported claims, missing citations, or calculation discrepancies.",
    },
  ],
  division: [
    {
      title: "Division exposure snapshot",
      subtitle: "Aggregate live division metrics and flag anomalies",
      role: "researcher",
      prompt:
        "Summarize current division exposures and flag any material changes or policy alerts with citations.",
    },
    {
      title: "Scenario stress test",
      subtitle: "Quantify tail-risk impact in Python sandbox",
      role: "analyst",
      prompt:
        "Run a stress-test comparison in the Python sandbox and output a chart plus structured findings.",
    },
    {
      title: "Compliance & policy check",
      subtitle: "Review deliverables before external export",
      role: "reviewer",
      prompt: "Check our latest division artifacts for citation coverage and export-readiness.",
    },
  ],
};
