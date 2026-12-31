import { describe, expect, it } from "vitest";

import pdf from "@/test/pdf-tables.json";

import { matchPassage } from "./match-passage";
import { findQuoteRanges } from "../../files/pdf-text";

const marks = (text: string, claim: string) =>
  (matchPassage(text, claim)?.ranges ?? []).map(([a, b]) => text.slice(a, b).replace(/\s+/g, " "));

describe("rows of a table in a PDF", () => {
  it.each([
    ["pnl", "Revenue was $1,310.8 million in 2025", "Revenue $ 1,310.8 $ 1,204.2 $ 1,101.0"],
    ["pnl", "Revenue grew to $1.3 billion in 2025", "Revenue $ 1,310.8 $ 1,204.2 $ 1,101.0"],
    ["pnl", "Net income was $142.2 million in 2025", "Net income 142.2 118.9 97.3"],
    [
      "pnl",
      "The provision for income taxes was $47.4 million in 2025",
      "Provision for income taxes 47.4 41.0 36.2",
    ],
    ["pnl", "Diluted EPS was $2.35", "Diluted earnings per share 2.35 1.97 1.61"],
    ["pnl", "Diluted earnings per share were $2.35", "Diluted earnings per share 2.35 1.97 1.61"],
    [
      "pnl",
      "Net debt was $398 million at year end",
      "Net debt was $398 million at year end, down from $410 million a year earlier.",
    ],
    [
      "blank",
      "The provision for income taxes was $47.4 million in 2025",
      "Provision for income taxes 47.4 41.0 36.2",
    ],
    ["blank", "Restructuring charges were $9.0 million in 2024", "Restructuring charges (9.0)"],
    ["blank", "Gross profit rose to $498.4 million", "Gross profit 498.4 444.1 399.5"],
    [
      "debt",
      "The Term Loan B has $400.0 million outstanding and matures in June 2031",
      "Term Loan B $ 400.0 S+325 June 2031",
    ],
    ["debt", "Term Loan A is $250 million", "Term Loan A $ 250.0 S+275 June 2029"],
    [
      "debt",
      "The 6.50% Senior Notes have $300 million outstanding",
      "6.50% Senior Notes $ 300.0 6.50% March 2032",
    ],
    [
      "debt",
      "The 7.00% Senior Notes have $300 million outstanding",
      "7.00% Senior Notes $ 300.0 7.00% March 2030",
    ],
    ["debt", "Total debt is $1,335 million", "Total debt $ 1,335.0"],
    [
      "debt",
      "The revolving credit facility has $85 million drawn",
      "Revolving credit facility $ 85.0 S+225 June 2029",
    ],
    ["single", "Cash was $112 million at December 31, 2025", "Cash and equivalents 112.4"],
    ["single", "Goodwill was $1,020.7 million", "Goodwill 1,020.7"],
    ["pnl", "EPS was $2.35", "Diluted earnings per share 2.35 1.97 1.61"],
    ["cap", "Total debt was 5.0x EBITDA", "Total debt 1,250.0 5.0x"],
    ["cap", "Senior secured debt was $650 million, or 2.6x EBITDA", "Senior secured debt 650.0 2.6x"],
  ] as const)("%s, row %#", (table, claim, row) => {
    expect(marks(pdf[table], claim)).toEqual([row]);
    const pieces = pdf[table].split("\n").flatMap((l) =>
      l
        .trim()
        .split(/\s+/)
        .map((w) => `${w} `),
    );
    const found = findQuoteRanges(pieces, row)
      .map((r) => pieces[r.item]!.slice(r.start, r.end))
      .join(" ");
    expect(found.replace(/\s+/g, " ").trim()).toBe(row);
  });

  it("leaves sentences whole when a line ends in a figure", () => {
    const text =
      "Revenue for the year was\n$310 million, compared with 2024\nrevenue of $280 million. Capital spending in 2025 was $42\nmillion, in line with 2024.";
    expect(marks(text, "Revenue was $310 million, up from $280 million")).toEqual([
      "Revenue for the year was $310 million, compared with 2024 revenue of $280 million.",
    ]);
    expect(marks(text, "Capital spending was $42 million in 2025")).toEqual([
      "Capital spending in 2025 was $42 million, in line with 2024.",
    ]);
  });
});

describe("what stands near the same number", () => {
  it.each([
    [
      "The following table presents our net debt as of December 31, 2025. Net debt was $398 million at year end, down from $410 million.",
      "Net debt was $398 million at December 31, 2025",
      ["Net debt was $398 million at year end, down from $410 million."],
    ],
    [
      "Item | Amount\nCash and equivalents | 112\nRestricted cash | 31",
      "Cash was $112 million at December 31, 2025",
      ["Cash and equivalents | 112"],
    ],
    [
      "Capex fell 12% in May 12, 2025 terms. Capex of $12 million was approved.",
      "On 12 May 2025 capex of $12 million was approved",
      ["Capex of $12 million was approved."],
    ],
    [
      "Item | FY25\nRevenue | 310\nEBITDA | 45",
      "The company had revenue of $310 million and EBITDA of $45 million",
      ["Revenue | 310", "EBITDA | 45"],
    ],
    [
      "Facility | Size\nTerm Loan A | 250\nTerm Loan B | 400",
      "Term Loan A is $250 million and Term Loan B is $400 million",
      ["Term Loan A | 250", "Term Loan B | 400"],
    ],
    [
      "Margin | FY25\nGross margin | 38%\nOperating margin | 21%",
      "Gross margin was 38% and operating margin 21%",
      ["Gross margin | 38%", "Operating margin | 21%"],
    ],
    [
      "Item | FY25\nCapital expenditures | (61.0)\nFree cash flow | 79.0",
      "Capex was $61 million",
      ["Capital expenditures | (61.0)"],
    ],
    [
      "Metric | FY24 | FY25\nEBITDA | 1190 | 1262\nAdj. EBITDA | 1225 | 1318",
      "Adjusted EBITDA was $1.3 billion in FY25",
      ["Adj. EBITDA | 1225 | 1318"],
    ],
    [
      "Metric | FY25\nEBITDA | 45.2\nEBITDA (adj.) | 44.8",
      "Adjusted EBITDA was $45 million",
      ["EBITDA (adj.) | 44.8"],
    ],
    ["Metric | FY25\nEBITDA | 45.2\nAdj. EBITDA | 44.8", "EBITDA was $45 million", ["EBITDA | 45.2"]],
    ["Metric | FY25\nEPS | 2.35\nDPS | 0.40", "EPS was $2.35", ["EPS | 2.35"]],
    ["Metric | FY25\nLTV | 65%\nICR | 2.1x", "The LTV is 65%", ["LTV | 65%"]],
    [
      "Asset | Value\nBuilding 12 | 50.0\nBuilding 14 | 50.0",
      "Building 14 is valued at $50 million",
      ["Building 14 | 50.0"],
    ],
    [
      "Revenue increased 12% in the first quarter on price. Revenue increased 12% in the second quarter on volume.",
      "Revenue increased 12% in Q2",
      ["Revenue increased 12% in the second quarter on volume."],
    ],
    [
      "Revenue increased 12% in the first half on price. Revenue increased 12% in the second half on volume.",
      "Revenue increased 12% in H2 2025",
      ["Revenue increased 12% in the second half on volume."],
    ],
    [
      "Term Loan A totals $250 million and matures early. Term Loan B totals $250 million and matures late.",
      "The term loan totals $250 million",
      [],
    ],
    [
      "Revenue grew 12% to $310 million. Revenue rose by 12% to reach $310 million.",
      "Revenue was $310 million, growth of 12%",
      ["Revenue grew 12% to $310 million."],
    ],
    [
      "Revenue ($m) | 2023 | 2024 | 2025\nTotal revenue | 1850 | 1930 | 2010",
      "Total revenue was $2.0 billion in 2025",
      ["Total revenue | 1850 | 1930 | 2010"],
    ],
    ["Year | Revenue\n2024 | 280\n2025 | 310", "Revenue in 2025 was $310 million", ["2025 | 310"]],
    [
      "Term Loan B | 400.0 | S+325\nNotes | 300.0 | 7.00%",
      "Term Loan B is $400 million",
      ["Term Loan B | 400.0 | S+325"],
    ],
    [
      " | Three months | | Twelve months | \n | 2025 | 2024 | 2025 | 2024\nRevenue | 82.1 | 75.0 | 310.4 | 280.2",
      "Revenue for the twelve months was $310.4 million",
      ["Revenue | 82.1 | 75.0 | 310.4 | 280.2"],
    ],
    [
      "| Covenant | Limit | Actual |\n|---|---|---|\n| Net leverage | 5.50x | 4.12x |\n| Interest cover | 2.00x | 3.40x |",
      "Net leverage is 4.1x against a limit of 5.5x",
      ["| Net leverage | 5.50x | 4.12x |"],
    ],
    [
      "Margin\tFY24\tFY25\nSpread\t325 bps\t300 bps\nFloor\t50 bps\t50 bps",
      "The spread is 300 bps",
      ["Spread 325 bps 300 bps"],
    ],
    [
      "Acme Credit Agreement\n\nThe facility closed on 14 March 2024.\n\nThe loans mature on 30 June 2030.",
      "The 30 June 2030 maturity under the Acme agreement",
      ["The loans mature on 30 June 2030."],
    ],
    [
      "ACME Q4 2026 CALL\nDate: December 17, 2026 | 8:30 AM EST\nParticipants:",
      "Results are on a December 17 call",
      ["Date: December 17, 2026 | 8:30 AM EST"],
    ],
    [
      "net debt was $800 million, placing net leverage at\n4.10x LTM Adjusted EBITDA. That leaves us with 18.0% covenant headroom against our Q4 2026\n5.00x acquisition cap, and positions us for 2027.",
      "That gives 18.0% headroom under the 5.00x acquisition cap",
      [
        "That leaves us with 18.0% covenant headroom against our Q4 2026 5.00x acquisition cap, and positions us for 2027.",
      ],
    ],
    [
      "Metric ($M)\nQ4 2026A\nFY 2027E\nAdj. EBITDA\n$195.0\n$212.0\nCash Interest\n$55.3\n$54.4\nHeadroom vs 4.75x\n13.7%*\n26.3%",
      "The deck shows headroom of 26.3% for FY27",
      ["Headroom vs 4.75x 13.7%* 26.3%"],
    ],
    [
      "Term Loan B 400.0 S+325\nNotes 300.0 7.00%\n\nTerm Loan B 400.0 S+325\nTotal 700.0 100%",
      "Term Loan B is $400 million",
      ["Term Loan B 400.0 S+325"],
    ],
  ] as [string, string, string[]][])("case %#", (text, claim, want) => {
    expect(marks(text, claim)).toEqual(want);
  });
});
