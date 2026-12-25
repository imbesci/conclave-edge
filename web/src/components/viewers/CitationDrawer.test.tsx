import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { api } from "@/lib/api";
import { CitationDrawer, highlightSupportingSentences } from "./CitationDrawer";

const TRANSCRIPT = `============================================================
NORTHWIND LOGISTICS (NWLG) — Q4 2026 EARNINGS CALL TRANSCRIPT EXCERPT
Date: December 17, 2026 | 8:30 AM EST
============================================================

David Chen (CEO): Q1 2027 contract renewals are tracking nicely at +3.5% to +4.5% pricing across core lanes.
We have captured $9.5M of cold-chain synergies to date against our $15M full-year target, and we guide cold-chain margins to 18.0% to 18.5%.
Marcus Vance (CFO): Capex drops from $92M to $58M as ERP integration concludes.`;

describe("CitationDrawer sentence highlighting & exact section selection", () => {
  it("highlights only the exact supporting sentence from a cited claim instead of the header", () => {
    const segs = highlightSupportingSentences(
      TRANSCRIPT,
      "Cold-chain synergies of $9.5M have been captured against a $15M target, and management guides cold-chain margins to 18.0–18.5%.",
    );
    expect(segs).not.toBeNull();
    const hits = segs!.filter((s) => s.hit).map((s) => s.text);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toContain("$9.5M of cold-chain synergies");
    expect(hits[0]).not.toContain("NORTHWIND LOGISTICS");
  });

  it("opens the exact cited section and marks the matching sentence when claimContext is provided", async () => {
    const spy = vi.spyOn(api, "citation").mockImplementation(async ({ object_ref }) => ({
      server: "room_files",
      object_ref,
      kind: "passage",
      title: "northwind_q4_earnings_call_excerpt.txt",
      read_at: "2026-12-25T13:01:00Z",
      space_name: "Credit review",
      epoch: 1,
      related_artifacts: [],
      evidence: { text: TRANSCRIPT, page: 1, passage: object_ref.endsWith("#1") ? 1 : 0 },
    }));

    const s0 = { server: "room_files", object_ref: "art_1#0", title: "northwind.txt" };
    const s1 = { server: "room_files", object_ref: "art_1#1", title: "northwind.txt" };
    const { container } = render(
      <CitationDrawer
        target={{
          source: s1,
          allSources: [s0, s1],
          label: "northwind.txt",
          claimContext: "Q1 2027 contract renewals are pricing up 3.5–4.5%.",
        }}
        onClose={() => {}}
      />,
    );

    await waitFor(() => expect(spy).toHaveBeenCalledWith(expect.objectContaining({ object_ref: "art_1#1" })));
    const sec2 = screen.getByRole("tab", { name: "Section 2" });
    expect(sec2.getAttribute("aria-selected")).toBe("true");
    await waitFor(() => {
      const mark = container.querySelector("mark");
      expect(mark?.textContent).toContain("Q1 2027 contract renewals");
    });
    spy.mockRestore();
  });
});
