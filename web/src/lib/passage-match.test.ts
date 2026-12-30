import { describe, expect, it } from "vitest";

import { claimCell, claimHasNumber, matchPassage, segmentsOf } from "./passage-match";

const highlightSupportingSentences = (passage: string, claim: string) => {
  const m = matchPassage(passage, claim);
  return m && segmentsOf(passage, m.ranges);
};

const TRANSCRIPT = `============================================================
NORTHWIND LOGISTICS (NWLG) — Q4 2026 EARNINGS CALL TRANSCRIPT EXCERPT
Date: December 17, 2026 | 8:30 AM EST
============================================================

David Chen (CEO): Q1 2027 contract renewals are tracking nicely at +3.5% to +4.5% pricing across core lanes.
We have captured $9.5M of cold-chain synergies to date against our $15M full-year target, and we guide cold-chain margins to 18.0% to 18.5%.
Marcus Vance (CFO): Capex drops from $92M to $58M as ERP integration concludes.`;

describe("the sentence a statement rests on", () => {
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

  it("marks one row of a table, and the number in it by its size", () => {
    const sheet = "Facility | Maturity | Drawn ($m)\nTerm Loan B | 2030-06-30 | 231.75\nRevolver | 2029-01-15 | 18.1";
    const m = matchPassage(sheet, "The revolver has $18.1M drawn.")!;
    expect(sheet.slice(...m.best!)).toBe("Revolver | 2029-01-15 | 18.1");
    expect(claimCell("The revolver has $18.1M drawn.", sheet.slice(...m.best!))).toBe(2);
    expect(claimHasNumber("Exposure is $25M", 25_000_000)).toBe(true);
    expect(claimHasNumber("Exposure is $25M", 24_000_000)).toBe(false);
    expect(claimHasNumber("LTV of 65%", 0.65)).toBe(true);
  });

  it("reads the number of a row by the heading of its column", () => {
    const t = "Quarter | Coverage | Capex\nQ1 2026 | 2.4 | 12\nQ2 2026 | 2.9 | 17\nQ3 2026 | 3.3 | 21";
    const row = (claim: string) => t.slice(...(matchPassage(t, claim)?.best ?? [0, 0]));
    expect(row("Coverage reached 2.9 in Q2 2026")).toBe("Q2 2026 | 2.9 | 17");
    expect(row("Capex was 21 in Q3")).toBe("Q3 2026 | 3.3 | 21");
    expect(row("Headcount was 21 in Q1")).toBe("");
  });

  const best = (text: string, claim: string) => {
    const b = matchPassage(text, claim)?.best;
    return b ? text.slice(...b) : null;
  };

  it("tells similar rows apart by the small things, and marks none when it can't", () => {
    const debt = "Facility | Drawn | Margin | Maturity\nTerm Loan A | 250.0 | S+275 | 2029\nTerm Loan B | 250.0 | S+325 | 2031";
    expect(best(debt, "Term Loan B is $250.0 million")).toContain("Term Loan B");
    expect(best(debt, "Term Loan A is $250.0 million")).toContain("Term Loan A");
    expect(best(debt, "The term loan is $250.0 million")).toBeNull();
    expect(matchPassage(debt, "The term loan is $250.0 million")!.ranges).toEqual([]);
    const pnl = "Item | FY2025\nOperating income | 25.0\nNet income | (25.0)";
    expect(best(pnl, "Net income was a loss of $(25.0) million")).toBe("Net income | (25.0)");
    expect(best(pnl, "Operating income was $25.0 million")).toBe("Operating income | 25.0");
    expect(best("Metric | FY25\nAdjusted EBITDA | 45.0\nEBITDA | 45.0", "EBITDA was $45.0 million")).toBe("EBITDA | 45.0");
  });

  it("marks one place, and a second only for a number the first doesn't have", () => {
    const prose = "Revenue increased 12% in Q3 2024, driven by price. Revenue increased 12% in Q3 2025, driven by volume.";
    const m = matchPassage(prose, "Revenue rose 12% in Q3 2025")!;
    expect(m.ranges).toEqual([m.best]);
    expect(prose.slice(...m.best!)).toContain("2025");
    const regions = "Region | Revenue\nAmericas | 24.6\nAPAC | 25.1";
    expect(matchPassage(regions, "APAC revenue was $25 million")!.ranges).toHaveLength(1);
    expect(best(regions, "APAC revenue was $25 million")).toBe("APAC | 25.1");
    const two = "Revenue for the period was $310 million. Capital spending for the period was $42 million.";
    expect(matchPassage(two, "Revenue was $310 million against capital spending of $42 million")!.ranges).toHaveLength(2);
  });

  it("reads the headings of a table whose first column has none", () => {
    const t = " | FY2024 | FY2025\nRevenue | 120 | 130\nEBITDA | 130 | 145";
    const m = matchPassage(t, "FY2025 revenue was 130")!;
    expect(m.ranges.map((r) => t.slice(...r))).toEqual(["Revenue | 120 | 130"]);
    expect(claimCell("FY2025 revenue was 130", "Revenue | 130 | 130", ["", "FY2024", "FY2025"])).toBe(2);
    expect(claimCell("Revenue was 130", "Revenue | 130 | 130", ["", "FY2024", "FY2025"])).toBe(-1);
  });

  it("stays quick on a long run of digits", () => {
    const t0 = performance.now();
    matchPassage("9".repeat(100_000), "Revenue rose 12% to $310 million");
    expect(performance.now() - t0).toBeLessThan(1000);
  });

  it("finds the one line of a JSON file", () => {
    const json = '{\n  "issuer": "Northwind",\n  "covenant_headroom": 0.18,\n  "revolver_drawn": 0.533\n}';
    const m = matchPassage(json, "The revolver is 53.3% drawn, close to the covenant trigger.")!;
    expect(json.slice(...m.best!)).toBe('"revolver_drawn": 0.533');
  });
});
