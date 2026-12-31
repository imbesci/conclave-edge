import { describe, expect, it } from "vitest";
import { iso, draftOf, step, handOver, on, bars, build, REAL } from "./setup";

describe("the bars of a run with many quick steps", () => {
  it("are few and readable, where 32 calls would be slivers", () => {
    const got = build({ draft: draftOf({ phase: "thinking" }), steps: REAL, now: 66 });
    expect(got.lanes).toHaveLength(1);
    const lead = on(got, "root");
    expect(lead.length).toBeGreaterThanOrEqual(3);
    expect(lead.length).toBeLessThanOrEqual(6);
    expect(lead[0]).toMatchObject({ label: "Reasoning", start: 0, end: 17.58 });
    expect(lead.at(-1)).toMatchObject({ label: "Reasoning", end: Infinity, status: "active" });
    expect(lead.every((t) => t.status !== "error")).toBe(true);
  });

  it("puts the calls of one turn into one bar", () => {
    const turn = [
      step("a", "room_files.read", 20, 20.1),
      step("b", "sandbox.office_inspect", 20.02, 20.6),
      step("c", "store1.query", 20.03, 20.2),
    ];
    const got = build({ draft: draftOf(), steps: turn, now: 60 });
    const withSteps = on(got, "root").filter((t) => t.source);
    expect(withSteps).toHaveLength(1);
    expect(withSteps[0]!.meta).toMatch(/Read 1 source.*Checked the file.*Searched the warehouse/);
  });

  it("keeps steps that follow each other on one row, however short they are", () => {
    const got = build({
      draft: draftOf(),
      steps: [step("a", "sandbox.python", 24, 24.8), step("b", "store1.query", 25, 25.4)],
      now: 60,
    });
    expect(new Set(on(got, "root").map((t) => t.laneId)).size).toBe(1);
  });

  it("gives long thinking a bar of its own, named after what came of it", () => {
    const steps = [step("a", "docs.search", 58.4, 58.5), step("b", "sandbox.python", 199, 201)];
    const got = build({ draft: draftOf({ phase: "thinking" }), steps, now: 240 });
    expect(bars(got).map((b) => b[0])).toEqual([
      "Reasoning",
      "Searched research",
      "Wrote code",
      "Ran Python",
      "Reasoning",
    ]);
    const [, searched, wrote, ran] = on(got, "root");
    expect(searched!.start).toBe(58.4);
    expect(wrote).toMatchObject({ end: 199, status: "done" });
    expect(wrote!.source).toBeUndefined();
    expect(ran).toMatchObject({ start: 199, source: "python" });
  });

  it("puts two bars in a row that say the same together", () => {
    const steps = [
      step("a", "store1.query", 10, 10.2),
      step("b", "store1.query", 30, 30.2),
      step("c", "store1.query", 50, 50.2),
    ];
    const got = build({ steps, startedAt: iso(0), endedAt: iso(52), runStatus: "done" });
    expect(bars(got).filter((b) => b[0] === "Searched the warehouse")).toHaveLength(1);
  });

  it("names a bar after the first place it searched, and says the rest in its description", () => {
    const steps = [
      step("a", "store1.query", 10, 10.2),
      step("b", "crm.search", 10.1, 10.3),
      step("c", "room_files.read", 10.1, 10.2),
    ];
    const got = build({ draft: draftOf(), steps, now: 60 });
    const bar = on(got, "root").find((t) => t.source)!;
    expect(bar.label).toBe("Searched the warehouse");
    expect(bar.meta).toContain("Searched the warehouse and client notes, read 1 source");
  });
});

describe("the mark of a bar", () => {
  const files = [
    {
      artifact_id: "art_pdf",
      name: "filing.pdf",
      kind: "pdf",
      size_bytes: 1,
      created_at: iso(0),
      task_id: null,
    },
    {
      artifact_id: "art_xls",
      name: "book.xlsx",
      kind: "xlsx",
      size_bytes: 1,
      created_at: iso(0),
      task_id: null,
    },
  ];
  const markOf = (tool: string, args?: string) =>
    on(build({ draft: draftOf(), steps: [step("a", tool, 20, 21, { args })], files, now: 60 }), "root").find(
      (t) => t.source,
    )?.source;

  it("is the tool, or the kind of file it worked on", () => {
    expect(markOf("store1.query")).toBe("store1");
    expect(markOf("docs.search")).toBe("docs");
    expect(markOf("crm.search")).toBe("crm");
    expect(markOf("diagrams.create")).toBe("diagrams");
    expect(markOf("sandbox.python")).toBe("python");
    expect(markOf("sandbox.exec")).toBe("sandbox");
    expect(markOf("room_files.read", "artifact=art_pdf")).toBe("pdf");
    expect(markOf("room_files.read")).toBe("room_files");
    expect(markOf("sandbox.office_inspect", "artifact=art_xls")).toBe("excel");
    expect(markOf("sandbox.office_create", "path=out/deck.pptx")).toBe("powerpoint");
    expect(markOf("artifacts.create", "title=Memo.docx")).toBe("word");
  });

  it("isn't there for thinking, waiting and coordinating", () => {
    const got = build({ draft: draftOf(), steps: [handOver("d1", "one", "One", 20)], now: 60 });
    expect(on(got, "root").map((t) => t.source)).toEqual([undefined, undefined]);
  });
});
