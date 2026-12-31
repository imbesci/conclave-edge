import { describe, expect, it } from "vitest";

import {
  EXPORT_CHECKS,
  readExportPattern,
  tryExportPattern,
  writeExportPattern,
} from "../files/export-check";
import {
  allowedList,
  blockedLists,
  choiceInWords,
  toolInWords,
  type Blocked,
  type CatalogServer,
} from "./tool-choice";

const docs: CatalogServer = {
  server_id: "docs",
  label: "Library",
  about: "",
  built_in: true,
  tools: [
    { name: "docs.search", label: "Search" },
    { name: "docs.read", label: "Read" },
  ],
};
const fresh: CatalogServer = { server_id: "erp", label: "ERP", about: "", built_in: false, tools: [] };
const all = [docs, fresh];

describe("a list of allowed tools", () => {
  const after = (list: string[], act: (c: ReturnType<typeof allowedList>) => void) => {
    let out = list;
    act(
      allowedList(all, list, (next) => {
        out = next;
      }),
    );
    return out;
  };

  it("reads whole servers and single tools, and keeps entries it doesn't know", () => {
    const c = allowedList(all, ["docs.*", "*.export"], () => {});
    expect(c.read(docs)).toEqual({ whole: true, on: ["docs.search", "docs.read"] });
    expect(c.read(fresh)).toEqual({ whole: false, on: [] });
    expect(c.unknown).toEqual(["*.export"]);
    expect(after(["docs.*", "*.export"], (x) => x.write(docs, { whole: false, on: ["docs.read"] }))).toEqual([
      "*.export",
      "docs.read",
    ]);
    expect(after(["docs.gone", "docs.read"], (x) => x.write(docs, { whole: true, on: [] }))).toEqual([
      "docs.gone",
      "docs.*",
    ]);
    expect(after(["docs.*", "*.export"], (x) => x.forget("*.export"))).toEqual(["docs.*"]);
  });
});

describe("lists of what is blocked", () => {
  const after = (blocked: Blocked, act: (c: ReturnType<typeof blockedLists>) => void) => {
    let out = blocked;
    act(
      blockedLists(
        all,
        blocked,
        (id) => id === "erp",
        (next) => {
          out = next;
        },
      ),
    );
    return out;
  };
  const none: Blocked = { servers: [], tools: [] };

  it("writes a server that can be shut off, one that can't, and single tools", () => {
    expect(after(none, (c) => c.write(fresh, { whole: false, on: [] }))).toEqual({
      servers: ["erp"],
      tools: [],
    });
    expect(after(none, (c) => c.write(docs, { whole: false, on: [] }))).toEqual({
      servers: [],
      tools: ["docs.*"],
    });
    expect(after(none, (c) => c.write(docs, { whole: false, on: ["docs.read"] }))).toEqual({
      servers: [],
      tools: ["docs.search"],
    });
    expect(
      after({ servers: ["erp"], tools: ["docs.*", "x.y"] }, (c) => c.write(docs, { whole: true, on: [] })),
    ).toEqual({ servers: ["erp"], tools: ["x.y"] });
  });

  it("turns everything off and on", () => {
    expect(after({ servers: [], tools: ["x.y"] }, (c) => c.setAll(false))).toEqual({
      servers: ["erp"],
      tools: ["x.y", "docs.*"],
    });
    expect(after({ servers: ["erp"], tools: ["x.y", "docs.*"] }, (c) => c.setAll(true))).toEqual({
      servers: [],
      tools: ["x.y"],
    });
  });

  it("says what is off", () => {
    const c = blockedLists(
      all,
      { servers: ["erp"], tools: ["docs.read", "x.y"] },
      () => true,
      () => {},
    );
    expect(choiceInWords(all, c, "off")).toBe("Library (1 of 2), ERP, x.y");
    expect(
      choiceInWords(
        all,
        blockedLists(
          all,
          none,
          () => true,
          () => {},
        ),
        "off",
      ),
    ).toBe("");
  });
});

it("names a tool in words", () => {
  expect([
    toolInWords(all, "docs.*"),
    toolInWords(all, "docs.read"),
    toolInWords(all, "docs.nope"),
    toolInWords(all, "x.y"),
  ]).toEqual(["Library: every tool", "Library: Read", null, null]);
});

describe("the export check", () => {
  it("goes to a pattern and back", () => {
    const ids = EXPORT_CHECKS.map((c) => c.id);
    expect(readExportPattern(writeExportPattern(ids, "Orion|Vega"))).toEqual({
      ticked: ids,
      own: "Orion|Vega",
    });
    expect(readExportPattern(writeExportPattern(["card"], ""))).toEqual({ ticked: ["card"], own: "" });
    expect(readExportPattern("(SSN|x)")).toEqual({ ticked: [], own: "(SSN|x)" });
    expect(writeExportPattern(ids, "").length).toBeLessThan(440);
    expect(writeExportPattern(["ssn"], " ")).toBe(writeExportPattern(["ssn"], ""));
    expect(writeExportPattern(["ssn"], "(?i)falcon")).toBe(`${EXPORT_CHECKS[0]!.pattern}|falcon`);
  });

  it("finds its own examples and leaves ordinary text alone", () => {
    const find = (id: string, text: string) =>
      tryExportPattern(EXPORT_CHECKS.find((c) => c.id === id)!.pattern, text);
    for (const id of ["ssn", "card", "iban"])
      expect(find(id, `x ${EXPORT_CHECKS.find((c) => c.id === id)!.about} y`)).toEqual({ stops: true });
    expect(find("strict", "STRICTLY  Confidential")).toEqual({ stops: true });
    expect(find("mnpi", "this is material nonpublic")).toEqual({ stops: true });
    expect(find("strict", "confidential")).toEqual({ stops: false });
    for (const iban of [
      "DE89 3704 0044 0532 0130 00",
      "DE89370400440532013000",
      "FR14 2004 1010 0505 0001 3M02 606",
      "NL91 ABNA 0417 1643 00",
      "NO93 8601 1117 947",
      "RO49 AAAA 1B31 0075 9384 0000",
      "MT84 MALT 0110 0001 2345 MTLC AST0 01S",
    ])
      expect(find("iban", iban)).toEqual({ stops: true });
    expect(find("card", "5555-5555-5555-4444 and 378282246310005")).toEqual({ stops: true });
    for (const plain of [
      "0.3333333333333333",
      "ABC,0.4567891234567891,2",
      "4567891234567891.25",
      "Revenue 2021 2022 2023 2024",
      "FY25 cash flow from operations",
      "FY24 FULL YEAR 2024 results",
      "IT24 PLAN with 2024 costs",
    ])
      for (const c of EXPORT_CHECKS) expect([c.id, find(c.id, plain)]).toEqual([c.id, { stops: false }]);
    expect(tryExportPattern("(?i)project falcon", "PROJECT FALCON")).toEqual({ stops: true });
    expect(tryExportPattern("falcon|", "x")).toHaveProperty("problem");
    expect(tryExportPattern("(", "x")).toHaveProperty("problem");
  });
});
