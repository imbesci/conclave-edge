import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createRef } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Skill, SpaceDetail, SpaceTaskSummary } from "@/lib/api";
import { clearDrafts } from "@/lib/rooms/drafts";
import { FeaturesProvider } from "@/lib/account/feature-flags";
import { SpaceComposer } from "./SpaceComposer";
import { type SpaceComposerHandle } from "./composer-types";
import { activeRoomRun } from "../room/hooks/useRoomActions";

const room = (id: string) =>
  ({
    space_id: id,
    kind: "personal",
    name: id,
    current_epoch: 1,
    member: true,
    members: ["ana"],
    people: [],
  }) as unknown as SpaceDetail;

const props = {
  me: "ana",
  skills: [],
  files: [],
  sending: false,
  uploading: false,
  modelPref: { provider: "scripted" as const, modelId: null, thinkingLevel: null },
  onModelPrefChange: () => {},
  onSend: async () => true,
  onSteer: async () => true,
  onRunSkill: async () => true,
};
const box = () => screen.getByRole("textbox") as HTMLTextAreaElement;
const type = (value: string) => fireEvent.change(box(), { target: { value } });
const enter = () => fireEvent.keyDown(box(), { key: "Enter" });

beforeEach(clearDrafts);

describe("what is typed in the message box", () => {
  it("stays when the room finishes loading, and is not sent before that", async () => {
    const onSend = vi.fn(async () => true);
    const { rerender } = render(<SpaceComposer {...props} onSend={onSend} roomId="a" space={undefined} />);
    type("Check clause 14");
    enter();
    expect(onSend).not.toHaveBeenCalled();
    rerender(<SpaceComposer {...props} onSend={onSend} roomId="a" space={room("a")} />);
    expect(box().value).toBe("Check clause 14");
  });

  it("is kept per room, also when the page is left", () => {
    const { rerender, unmount } = render(<SpaceComposer {...props} roomId="a" space={room("a")} />);
    type("for a");
    rerender(<SpaceComposer {...props} roomId="b" space={undefined} />);
    expect(box().value).toBe("");
    type("for b");
    rerender(<SpaceComposer {...props} roomId="a" space={room("a")} />);
    expect(box().value).toBe("for a");
    unmount();
    render(<SpaceComposer {...props} roomId="b" space={room("b")} />);
    expect(box().value).toBe("for b");
  });

  it("is never shown to another person", () => {
    const { rerender } = render(<SpaceComposer {...props} roomId="a" space={room("a")} />);
    type("ana's words");
    rerender(<SpaceComposer {...props} me="ben" roomId="a" space={room("a")} />);
    expect(box().value).toBe("");
  });

  it.each([
    [true, ""],
    [false, "slow one"],
  ])("a send that ends (%s) in the next room only touches its own room", async (ok, left) => {
    let done: (ok: boolean) => void = () => undefined;
    const onSend = () => new Promise<boolean>((r) => (done = r));
    const { rerender } = render(<SpaceComposer {...props} onSend={onSend} roomId="a" space={room("a")} />);
    type("slow one");
    enter();
    rerender(<SpaceComposer {...props} onSend={onSend} roomId="b" space={room("b")} />);
    type("for b");
    await act(async () => done(ok));
    expect(box().value).toBe("for b");
    rerender(<SpaceComposer {...props} onSend={onSend} roomId="a" space={room("a")} />);
    expect(box().value).toBe(left);
  });
});

it("sends the text as a new question when the run it was meant for is over", async () => {
  const onSend = vi.fn(async (_: { text: string }) => true);
  render(
    <SpaceComposer
      {...props}
      onSend={onSend}
      onSteer={async () => "ended"}
      activeTaskId="t1"
      roomId="a"
      space={room("a")}
    />,
  );
  type("And the covenants?");
  enter();
  await waitFor(() => expect(onSend).toHaveBeenCalledOnce());
  expect(onSend.mock.calls[0]![0].text).toBe("And the covenants?");
  await waitFor(() => expect(box().value).toBe(""));
});

it("lets the user switch between Steer and Queue cleanly in the footer without a top banner", async () => {
  const onSteer = vi.fn(async (_text: string, _mode: "steer" | "follow_up") => true);
  const { container } = render(
    <SpaceComposer {...props} onSteer={onSteer} activeTaskId="t1" roomId="a" space={room("a")} />,
  );
  expect(container.querySelector(".steer-composer-bar")).toBeNull();
  expect(container.querySelector(".is-agent-live")).toBeNull();

  fireEvent.click(screen.getByRole("radio", { name: "Queue" }));
  type("Check maturities next");
  enter();
  await waitFor(() =>
    expect(onSteer).toHaveBeenCalledWith(
      "Check maturities next",
      "follow_up",
      expect.objectContaining({ role: "lead" }),
    ),
  );

  fireEvent.click(screen.getByRole("radio", { name: "Steer" }));
  type("Actually focus on 2027 capex");
  enter();
  await waitFor(() =>
    expect(onSteer).toHaveBeenCalledWith(
      "Actually focus on 2027 capex",
      "steer",
      expect.objectContaining({ role: "lead" }),
    ),
  );
});

describe("a /skill with a file attached from disk", () => {
  const skill = (parameters: Skill["parameters"]) =>
    ({ skill_id: "k1", slug: "brief", name: "Brief", enabled: true, parameters }) as unknown as Skill;
  const lease = new File(["x"], "lease.pdf");
  const attach = (container: HTMLElement) =>
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [lease] } });

  it.each([true, false])(
    "gets the file when typed, and only a run that started (%s) takes it out of the box",
    async (ok) => {
      const onRunSkill = vi.fn(async (_: { files: File[] }) => ok);
      const { container } = render(
        <SpaceComposer
          {...props}
          skills={[skill([])]}
          onRunSkill={onRunSkill}
          roomId="a"
          space={room("a")}
        />,
      );
      attach(container);
      type("/brief look at the attached");
      await act(async () => enter());
      expect(onRunSkill).toHaveBeenCalledOnce();
      expect(onRunSkill.mock.calls[0]![0].files).toEqual([lease]);
      expect(box().value).toBe(ok ? "" : "/brief look at the attached");
      expect(Boolean(screen.queryByText("lease.pdf"))).toBe(!ok);
    },
  );

  it.each([true, false])(
    "gets the file from the form, and only a run that started (%s) takes it out of the box",
    async (ok) => {
      const onRunSkill = vi.fn(async (_: { files: File[] }) => ok);
      const topic = {
        name: "topic",
        label: "Topic",
        type: "text",
        required: false,
      } as Skill["parameters"][number];
      const { container } = render(
        <SpaceComposer
          {...props}
          skills={[skill([topic])]}
          onRunSkill={onRunSkill}
          roomId="a"
          space={room("a")}
        />,
      );
      attach(container);
      type("/brief");
      fireEvent.submit(container.querySelector("form.composer")!);
      const run = await screen.findByRole("button", { name: "Use /brief" });
      await act(async () => void fireEvent.submit(run.closest("form")!));
      expect(onRunSkill).toHaveBeenCalledOnce();
      expect(onRunSkill.mock.calls[0]![0].files).toEqual([lease]);
      expect(Boolean(screen.queryByText("lease.pdf"))).toBe(!ok);
      expect(Boolean(screen.queryByRole("button", { name: "Use /brief" }))).toBe(!ok);
    },
  );
});

describe("the run the room's own box talks to", () => {
  const task = (task_id: string, more: Partial<SpaceTaskSummary> = {}): SpaceTaskSummary => ({
    task_id,
    status: "running",
    requested_by: "ana",
    thread_root_id: null,
    ...more,
  });
  it("is never a thread's run, nor a colleague's that is not on screen", () => {
    expect(activeRoomRun([], [task("t1", { thread_root_id: "m1" })], "ana")).toBeNull();
    expect(activeRoomRun([], [task("t1", { requested_by: "ben" })], "ana")).toBeNull();
    expect(activeRoomRun([], [task("t1", { status: "cancelled" })], "ana")).toBeNull();
    expect(
      activeRoomRun([{ task_id: "t1", thread_root_id: null }], [task("t1", { thread_root_id: "m1" })], "ana"),
    ).toBeNull();
  });
  it("is the person's own, or the one answering on screen", () => {
    expect(activeRoomRun([], [task("t0", { requested_by: "ben" }), task("t1")], "ana")).toBe("t1");
    const shown = [
      { task_id: "t0", thread_root_id: null },
      { task_id: "t1", thread_root_id: null },
    ];
    expect(activeRoomRun(shown, [task("t0", { requested_by: "ben" }), task("t1")], "ana")).toBe("t1");
    expect(activeRoomRun(shown.slice(0, 1), [task("t0", { requested_by: "ben" })], "ana")).toBe("t0");
  });
});

describe("compact mobile composer (iPhone viewport)", () => {
  const origMatchMedia = window.matchMedia;
  const mockMobile = () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: vi.fn((query: string) => ({
        matches: query.includes("740px"),
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  };

  it("collapses controls into one sleek row with popovers for tools, mode, and unified model+thinking", async () => {
    mockMobile();
    try {
      const onSend = vi.fn(async () => true);
      const onModelPrefChange = vi.fn();
      const catalog = {
        provider: "openrouter" as const,
        default_model: "google/gemini-4-neon",
        models: [
          {
            id: "google/gemini-4-neon",
            name: "Gemini 4 Neon",
            group: "Gemini",
            reasoning: true,
            thinking_levels: ["low", "high"] as ("low" | "high")[],
          },
        ],
      };

      const { container } = render(
        <FeaturesProvider features={{ "verification.answers": true }}>
          <SpaceComposer
            {...props}
            roomId="m1"
            space={room("m1")}
            modelsCatalog={catalog}
            modelPref={{ provider: "openrouter", modelId: "google/gemini-4-neon", thinkingLevel: null }}
            onModelPrefChange={onModelPrefChange}
            onSend={onSend}
          />
        </FeaturesProvider>,
      );

      expect(container.querySelector("form.composer.is-compact")).toBeTruthy();
      expect(box().placeholder).toBe("Ask anything…");
      expect(screen.queryByRole("radiogroup", { name: "Agent mode" })).toBeNull();

      fireEvent.click(screen.getByRole("button", { name: "Agent mode: Auto" }));
      fireEvent.click(await screen.findByText("Sandbox"));
      expect(screen.getByRole("button", { name: "Agent mode: Sandbox" }).textContent).toContain("Sandbox");

      fireEvent.click(screen.getByRole("button", { name: "Attachments and options" }));
      fireEvent.click(await screen.findByText("Check this answer"));
      expect(await screen.findByRole("button", { name: "Check this answer enabled" })).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: "Choose model for this thread" }));
      fireEvent.click(await screen.findByRole("button", { name: "High" }));
      expect(onModelPrefChange).toHaveBeenCalledWith({
        provider: "openrouter",
        modelId: "google/gemini-4-neon",
        thinkingLevel: "high",
      });

      type("Run quick calc");
      enter();
      await waitFor(() =>
        expect(onSend).toHaveBeenCalledWith(
          expect.objectContaining({
            text: "Run quick calc",
            role: "analyst",
            checkAnswer: true,
          }),
        ),
      );
    } finally {
      Object.defineProperty(window, "matchMedia", {
        configurable: true,
        writable: true,
        value: origMatchMedia,
      });
    }
  });

  it("hides Steer/Queue while empty during an active run and opens file picker directly when + has only Attach file", () => {
    mockMobile();
    try {
      const sharedRoom = {
        space_id: "shared-1",
        kind: "private",
        name: "Deal Room",
        current_epoch: 1,
        member: true,
        members: ["ana", "ben"],
        people: [
          { principal_id: "ana", display_name: "Ana" },
          { principal_id: "ben", display_name: "Ben" },
        ],
      } as unknown as SpaceDetail;

      const { rerender } = render(
        <SpaceComposer {...props} activeTaskId="t1" roomId="m2" space={room("m2")} />,
      );
      expect(screen.queryByRole("radiogroup", { name: "Delivery mode" })).toBeNull();
      type("Focus on covenants");
      expect(screen.getByRole("radiogroup", { name: "Delivery mode" })).toBeTruthy();

      rerender(<SpaceComposer {...props} roomId="shared-1" space={sharedRoom} />);
      expect(screen.getByRole("button", { name: "Attach file" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Attachments and options" })).toBeNull();
    } finally {
      Object.defineProperty(window, "matchMedia", {
        configurable: true,
        writable: true,
        value: origMatchMedia,
      });
    }
  });
});

describe("a skill chosen on the skills page", () => {
  const chosen = (parameters: Skill["parameters"]) =>
    ({ skill_id: "k1", slug: "brief", name: "Brief", enabled: true, parameters }) as unknown as Skill;

  it("is put ahead of what was typed in that space, and is not sent", () => {
    const ref = createRef<SpaceComposerHandle>();
    const onRunSkill = vi.fn(async () => true);
    render(<SpaceComposer {...props} ref={ref} onRunSkill={onRunSkill} roomId="a" space={room("a")} />);
    act(() => ref.current!.startSkill(chosen([])));
    expect(box().value).toBe("/brief ");
    type("/other the Falcon lease");
    act(() => ref.current!.startSkill(chosen([])));
    expect(box().value).toBe("/brief the Falcon lease");
    expect(onRunSkill).not.toHaveBeenCalled();
  });

  it("asks its questions there, and leaves what was typed", async () => {
    const ref = createRef<SpaceComposerHandle>();
    const onRunSkill = vi.fn(async (_: { values: Record<string, string> }) => true);
    render(<SpaceComposer {...props} ref={ref} onRunSkill={onRunSkill} roomId="a" space={room("a")} />);
    type("half a thought");
    act(() =>
      ref.current!.startSkill(
        chosen([
          {
            name: "topic",
            label: "Topic",
            type: "text",
            required: true,
            default: "rent",
          } as Skill["parameters"][number],
        ]),
      ),
    );
    await waitFor(() => expect(document.activeElement).toBe(screen.getByDisplayValue("rent")));
    expect(screen.getByDisplayValue("half a thought")).toBeTruthy();
    fireEvent.change(screen.getByDisplayValue("rent"), { target: { value: "covenants" } });
    fireEvent.click(screen.getByRole("button", { name: "Use /brief" }));
    await waitFor(() => expect(onRunSkill.mock.calls[0]![0].values).toEqual({ topic: "covenants" }));
  });
});
