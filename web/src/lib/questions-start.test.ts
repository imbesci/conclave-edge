import { afterEach, expect, it, vi } from "vitest";

import { api } from "./api";
import { reviewApi } from "./review";

afterEach(() => vi.unstubAllGlobals());

it("says with every run started from the conversation that this page shows an agent's questions", async () => {
  const sent: [string, unknown][] = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    sent.push([url, JSON.parse(String(init?.body))]);
    return new Response("{}", { status: 201, headers: { "content-type": "application/json" } });
  });
  await api.startRun("s1", "Write it");
  await reviewApi.sendMessage("s1", { text: "Write it", to: "agent" });
  await api.runSkill("skl_1", { space_id: "s1" });
  // The person is on the canvas there, and the card would come up in the conversation.
  await api.reviseArtifactWithAgent("s1", "art_1", { instruction: "Shorter" });
  expect(sent.map(([url, body]) => [url, (body as { can_ask?: boolean }).can_ask])).toEqual([
    ["/api/spaces/s1/runs", true],
    ["/api/spaces/s1/send", true],
    ["/api/skills/skl_1/run", true],
    ["/api/spaces/s1/artifacts/art_1/revise", undefined],
  ]);
});
