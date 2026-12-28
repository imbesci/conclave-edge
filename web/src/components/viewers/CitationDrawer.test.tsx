import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { api } from "@/lib/api";
import { CitationDrawer, highlightSupportingSentences } from "./CitationDrawer";
import { extractCiteContextFromButton } from "./Markdown";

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

  it("handles hard-wrapped PDF sentences, abbreviations, scale equivalents, unit isolation, and year-only guards (M6)", () => {
    // Hard-wrapped PDF prose + U.S. abbreviation stays one single highlighted sentence
    const pdfWrapped = [
      "Date: December 17, 2027",
      "",
      "Consolidated revenue for the U.S.",
      "segment reached $1,200 million during",
      "the period on stronger freight pricing.",
      "",
      "There are 5 employees in the small regional depot.",
      "© 2027 Northwind Inc.",
    ].join("\n");

    const scaledHit = highlightSupportingSentences(
      pdfWrapped,
      "U.S. segment revenue reached $1.2B on stronger freight pricing.",
    );
    expect(scaledHit).not.toBeNull();
    const scaledTexts = scaledHit!.filter((s) => s.hit).map((s) => s.text);
    expect(scaledTexts).toHaveLength(1);
    expect(scaledTexts[0]).toContain("U.S.");
    expect(scaledTexts[0]).toContain("$1,200 million");
    expect(scaledTexts[0]).toContain("stronger freight pricing.");

    // Percent 5.0% must NOT match bare "5 employees"
    const pctMiss = highlightSupportingSentences(pdfWrapped, "Operating margin rose 5.0%.");
    expect(pctMiss).toBeNull();

    // Year-only claim must NOT match date header or copyright footer
    const yearPassage = [
      "Date: December 17, 2027",
      "We expect steady margin expansion throughout 2027 as utilization improves.",
      "© 2027 Northwind Inc.",
    ].join("\n");
    const yearHit = highlightSupportingSentences(yearPassage, "Management expects margin expansion in 2027.");
    expect(yearHit).not.toBeNull();
    const yearTexts = yearHit!.filter((s) => s.hit).map((s) => s.text);
    expect(yearTexts).toHaveLength(1);
    expect(yearTexts[0]).toContain("steady margin expansion");

    // Hyphenated word alone must not clear threshold on an unrelated sentence
    const hyphenMiss = highlightSupportingSentences(
      "The cold-chain warehouse underwent routine roof maintenance.",
      "Cold-chain EBITDA margins exceeded 18.5%.",
    );
    expect(hyphenMiss).toBeNull();

    // Pathological 50,000 dots finishes quickly without throwing
    const t0 = performance.now();
    const dots = ".".repeat(50_000);
    expect(highlightSupportingSentences(dots, "Revenue rose 12%.")).toBeNull();
    expect(performance.now() - t0).toBeLessThan(1000);
  });

  it("extracts only the cited sentence, mid-sentence continuations, and table headers (M5)", () => {
    const host = document.createElement("div");
    host.innerHTML = `<p>Revenue grew 12% <button class="md-ref">1</button>. EBITDA margin reached 35% <button class="md-ref">2</button>.</p>`;
    const btns = host.querySelectorAll<HTMLElement>("button.md-ref");
    expect(extractCiteContextFromButton(btns[1]!)).toBe("EBITDA margin reached 35%");

    host.innerHTML = `<p>According to the latest 10-K filing <button class="md-ref">1</button>, revenue rose 12% to $4.2B. Unrelated sentence.</p>`;
    const midBtn = host.querySelector<HTMLElement>("button.md-ref")!;
    const midCtx = extractCiteContextFromButton(midBtn)!;
    expect(midCtx).toContain("According to the latest 10-K filing");
    expect(midCtx).toContain("revenue rose 12% to $4.2B.");
    expect(midCtx).not.toContain("Unrelated sentence");

    host.innerHTML = `<table><thead><tr><th>Issuer</th><th>2026E Revenue</th></tr></thead><tbody><tr><td>Northwind</td><td>$4.2B <button class="md-ref">1</button></td></tr></tbody></table>`;
    const tdBtn = host.querySelector<HTMLElement>("button.md-ref")!;
    const tdCtx = extractCiteContextFromButton(tdBtn)!;
    expect(tdCtx).toContain("Northwind");
    expect(tdCtx).toContain("2026E Revenue");
    expect(tdCtx).toContain("$4.2B");
  });

  it("opens the exact cited section without a wasted section-0 fetch and preserves Open file query fallback", async () => {
    const spy = vi.spyOn(api, "citation").mockImplementation(async ({ object_ref }) => ({
      server: "room_files",
      object_ref,
      kind: "passage",
      title: "northwind_q4_earnings_call_excerpt.txt",
      read_at: "2026-12-25T13:01:00Z",
      space_name: "Credit review",
      epoch: 1,
      related_artifacts: [],
      evidence: {
        text: TRANSCRIPT,
        page: 1,
        passage: object_ref.endsWith("#1") ? 1 : 0,
        query: "cold chain synergies margin",
      },
    }));

    const s0 = { server: "room_files", object_ref: "art_1#0", title: "northwind.txt" };
    const s1 = { server: "room_files", object_ref: "art_1#1", title: "northwind.txt" };
    const onOpenArtifact = vi.fn();
    const { container, rerender } = render(
      <CitationDrawer
        target={{
          source: s1,
          allSources: [s0, s1],
          label: "northwind.txt",
          artifactId: "art_1",
          claimContext: "Q1 2027 contract renewals are pricing up 3.5–4.5%.",
        }}
        onClose={() => {}}
        onOpenArtifact={onOpenArtifact}
      />,
    );

    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ object_ref: "art_1#1" }));
    expect(screen.getByRole("tab", { name: "Section 2" }).getAttribute("aria-selected")).toBe("true");
    await waitFor(() => {
      const mark = container.querySelector("mark");
      expect(mark?.textContent).toContain("Q1 2027 contract renewals");
    });

    // Without claimContext, Open file -> passes the full evidence query rather than a single highlighted token
    rerender(
      <CitationDrawer
        target={{
          source: s0,
          allSources: [s0, s1],
          label: "northwind.txt",
          artifactId: "art_1",
        }}
        onClose={() => {}}
        onOpenArtifact={onOpenArtifact}
      />,
    );
    await waitFor(() => expect(spy).toHaveBeenCalledWith(expect.objectContaining({ object_ref: "art_1#0" })));
    fireEvent.click(screen.getByRole("button", { name: "Open file →" }));
    expect(onOpenArtifact).toHaveBeenCalledWith(
      "art_1",
      expect.objectContaining({ highlight: "cold chain synergies margin" }),
    );
    spy.mockRestore();
  });
});

describe("CitationDrawer warehouse totals", () => {
  const show = async (evidence: Record<string, unknown>) => {
    cleanup();
    vi.spyOn(api, "citation").mockResolvedValue({
      server: "store1",
      object_ref: "query:exposure:1",
      title: "Exposure",
      kind: "sql_aggregate",
      read_at: "2026-12-25T13:01:00Z",
      space_name: "Credit review",
      epoch: 1,
      related_artifacts: [],
      evidence,
    });
    render(
      <CitationDrawer
        target={{ source: { server: "store1", object_ref: "query:exposure:1", title: "Exposure" } }}
        onClose={() => undefined}
      />,
    );
    await waitFor(() => expect(document.querySelectorAll("tbody td").length).toBeGreaterThan(0));
    return [...document.querySelectorAll("tbody td")].map((c) => c.textContent);
  };

  it("shows a figure by the unit the warehouse gives, not by its name", async () => {
    const columns = [
      { key: "drawn_share", label: "Drawn share", unit: "percent" },
      { key: "exp_share", label: "Exp share", unit: "fraction" },
      { key: "leverage_share", label: "Leverage share", unit: "ratio" },
      { key: "max_share", label: "Max share" },
    ];
    expect(await show({ columns, rows: [{ drawn_share: 23.5, exp_share: 0.25, leverage_share: 4.1, max_share: 7 }] })).toEqual([
      "23.5%",
      "25%",
      "4.1",
      "7",
    ]);
  });

  it("tells older results' shares and % changes by the query, and leaves the rest as they are", async () => {
    const columns = [
      { key: "exp", label: "Exp" },
      { key: "exp_pct_change", label: "Exp % change" },
      { key: "exp_share", label: "Exp share" },
      { key: "drawn_share", label: "Drawn share" },
    ];
    const sql =
      '("exp"::numeric / nullif(sum("exp"::numeric) over (), 0)) as "exp_share", ' +
      '(("exp"::numeric / nullif("lim"::numeric, 0)) * %(rm_0)s) as "drawn_share"';
    const rows = [{ exp: 10, exp_pct_change: 0.125, exp_share: 0.25, drawn_share: 23.5 }];
    expect(await show({ columns, rows, sql })).toEqual(["10", "12.5%", "25%", "23.5"]);
  });
});
