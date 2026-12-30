/** The other end: `conclave.store` as a page has it (`page_store.js`), with the app around the frame played by the test. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

type Ask = { conclave: number; op: string; since?: number; key?: string; value?: unknown; mine?: boolean };
type Item = { key: string; value: unknown; mine: boolean };
type Store = {
  list: () => Promise<Item[]>;
  save: (key: string, value: unknown) => Promise<void>;
  remove: (key: string) => Promise<void>;
  watch: (fn: (items: Item[]) => void) => () => void;
};
type Conclave = { store: Store & { mine: Store }; me: () => Promise<{ id: string }> };

const code = readFileSync(resolve(process.cwd(), "../services/edge-api/src/edge_api/routes/page_store.js"), "utf8");
let answer: (ask: Ask) => unknown;
let asked: Ask[];
const conclave = () => (window as unknown as { conclave: Conclave }).conclave;

beforeEach(() => {
  asked = [];
  answer = () => ({ rev: 1, me: { id: "ana" }, items: [] });
  vi.spyOn(window, "postMessage").mockImplementation(((ask: Ask) => {
    asked.push(ask);
    let data: object;
    try {
      data = { conclave: ask.conclave, ok: answer(ask) };
    } catch (err) {
      data = { conclave: ask.conclave, error: (err as Error).message };
    }
    queueMicrotask(() => window.dispatchEvent(new MessageEvent("message", { data, source: window })));
  }) as typeof window.postMessage);
  new Function(code)();
});
afterEach(() => vi.restoreAllMocks());

it("saves what can be written down, and refuses what would come out as nothing", async () => {
  for (const value of [0, false, "", [], { a: 1 }]) await conclave().store.save("a", value);
  expect(asked.filter((a) => a.op === "save").map((a) => a.value)).toEqual([0, false, "", [], { a: 1 }]);
  asked.length = 0;
  for (const value of [NaN, Infinity, new Date(NaN), () => 1, 10n]) await expect(conclave().store.save("a", value)).rejects.toThrow();
  expect(asked).toEqual([]);
  await conclave().store.save("a", null);
  await conclave().store.remove("b");
  expect(asked.filter((a) => a.op === "save").map((a) => [a.key, a.value])).toEqual([["a", null], ["b", null]]);
});

it("counts as saved when only looking again fails, and as failed when the save does", async () => {
  answer = (a) => {
    if (a.op === "list") throw new Error("offline");
    return { ok: true };
  };
  await expect(conclave().store.save("a", 1)).resolves.toBeUndefined();
  answer = () => {
    throw new Error("this page is full");
  };
  await expect(conclave().store.save("a", 1)).rejects.toThrow("full");
});

it("forgets what the person before could see when somebody else signs in", async () => {
  answer = () => ({ rev: 7, me: { id: "ana" }, items: [{ key: "note", value: "ana's own", mine: true }] });
  expect(await conclave().store.mine.list()).toHaveLength(1);
  answer = (a) => ({ rev: 7, me: { id: "ben" }, items: a.since === 7 ? null : [] });
  expect(await conclave().store.mine.list()).toEqual([]);
  expect((await conclave().me()).id).toBe("ben");
});
