import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { api, clearClientCaches, type Artifact, type CitationEvidence, type Message } from "@/lib/api";
import { DEFAULT_USER_PREFERENCES, UserPreferencesContext } from "@/lib/account/preferences";
import { SpaceContext } from "@/lib/rooms/space-context";
import { verificationApi } from "@/lib/verification/verification-api";
import { AgentCard } from "./AgentCard";

const answer = (text: string, sources: unknown[], id = "m1") =>
  ({
    message_id: id,
    epoch: 1,
    author: "agent:lead",
    kind: "agent",
    task_id: "t1",
    created_at: "2026-12-30T10:00:00Z",
    body: { text, sources },
  }) as unknown as Message;

const file = (artifact_id: string, over: Partial<Artifact> = {}) =>
  ({
    artifact_id,
    name: `${artifact_id}.pdf`,
    kind: "pdf",
    size_bytes: 1,
    created_at: "2026-12-30T09:00:00Z",
    task_id: null,
    ...over,
  }) as Artifact;

const TEXT = "Net leverage is 4.1x (`art_1#3`). The desk is long (`pos-1`). Built as `art_deck`.";
const SOURCES = [
  { server: "room_files", object_ref: "art_1#0", title: "Credit.pdf" },
  { server: "room_files", object_ref: "art_1#3", title: "Credit.pdf" },
  { server: "store1", object_ref: "pos-1", title: "Northwind bonds" },
  { server: "docs", object_ref: "doc-extra", title: "Sector note" },
];

function show(
  message: Message,
  {
    sourcesOn = true,
    onInspectCitation = vi.fn(),
    onOpenArtifact = vi.fn(),
    files = [file("art_1", { title: "Credit.pdf" }), file("art_deck", { title: "Deck.pptx" })],
  } = {},
) {
  const preferences = { ...DEFAULT_USER_PREFERENCES, extras: sourcesOn ? {} : { show_citations: false } };
  const view = render(
    <UserPreferencesContext value={{ preferences, loaded: true, updatePreferences: async () => null }}>
      <SpaceContext value={{ spaceId: "sp", me: "ana" }}>
        <AgentCard
          message={message}
          files={files}
          onInspectCitation={onInspectCitation}
          onOpenArtifact={onOpenArtifact}
        />
      </SpaceContext>
    </UserPreferencesContext>,
  );
  return { ...view, onInspectCitation, onOpenArtifact };
}

beforeEach(() => {
  clearClientCaches();
  vi.restoreAllMocks();
  vi.spyOn(verificationApi, "spaceStates").mockResolvedValue({ messages: {} });
});

it("shows source numbers by default, and one click asks for the exact passage with the statement it supports", () => {
  const { container, onInspectCitation, onOpenArtifact } = show(answer(TEXT, SOURCES));
  expect(container.querySelector(".ai-body")!.textContent).toBe(
    "Net leverage is 4.1x1. The desk is long2. Built as.",
  );
  fireEvent.click(screen.getByRole("button", { name: "Source 1: Credit.pdf" }));
  expect(onInspectCitation).toHaveBeenCalledWith(
    expect.objectContaining({
      source: expect.objectContaining({ object_ref: "art_1#3" }),
      artifactId: "art_1",
      messageId: "m1",
      exact: true,
      claimContext: "Net leverage is 4.1x",
    }),
  );
  fireEvent.click(screen.getByRole("button", { name: "File: Deck.pptx" }));
  expect(onOpenArtifact).toHaveBeenCalledWith("art_deck");
  expect(
    [...screen.getByTestId("conclave-sources").querySelectorAll("button")].map((b) => b.textContent),
  ).toEqual(["1Credit.pdf", "2Northwind bonds"]);
  expect(screen.queryByText(/verify|check this answer/i)).toBeNull();
});

it("shows neither numbers, list nor ids to a person who turned sources off", async () => {
  const { container } = show(answer(TEXT, SOURCES), { sourcesOn: false });
  expect(container.querySelector(".ai-body")!.textContent).toBe(
    "Net leverage is 4.1x. The desk is long. Built as.",
  );
  expect(screen.queryByTestId("conclave-sources")).toBeNull();
  const written = vi.fn(async () => undefined);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: written } });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
  });
  expect(written).toHaveBeenCalledWith("Net leverage is 4.1x. The desk is long. Built as Deck.pptx.");
});

it("keeps what was only read behind one quiet line, without the agent's own steps", () => {
  show(answer("Nothing cited here.", [SOURCES[3], { server: "sandbox", object_ref: "derived" }], "m2"));
  const strip = screen.getByTestId("conclave-sources");
  expect(strip.textContent).toBe("Read for this answer · 1");
  fireEvent.click(strip.querySelector("button")!);
  expect(strip.textContent).toContain("Sector note");
});

it("says when a cited file has a newer version, and opens it", () => {
  const files = [
    file("art_1", { title: "Credit.pdf", series_id: "s", version: 1 }),
    file("art_2", { title: "Credit.pdf", series_id: "s", version: 2, created_at: "2026-12-30T11:00:00Z" }),
  ];
  const { onOpenArtifact } = show(answer(TEXT, SOURCES, "m3"), { files });
  fireEvent.click(screen.getByRole("button", { name: "Credit.pdf has a newer version (v2)" }));
  expect(onOpenArtifact).toHaveBeenCalledWith("art_2");
});

it("shows what the source says when somebody points at its number", async () => {
  vi.spyOn(api, "citation").mockResolvedValue({
    server: "room_files",
    object_ref: "art_1#3",
    kind: "passage",
    title: "Credit.pdf",
    related_artifacts: [],
    evidence: { text: "Net leverage was 4.10x at year end.", page: 4 },
  } as unknown as CitationEvidence);
  show(answer(TEXT, SOURCES, "m4"));
  fireEvent.focus(screen.getByRole("button", { name: "Source 1: Credit.pdf" }));
  const peek = await screen.findByTestId("cite-peek");
  await waitFor(() =>
    expect(peek.querySelector("mark")?.textContent).toBe("Net leverage was 4.10x at year end."),
  );
  expect(peek.textContent).toContain("Page 4");
});
