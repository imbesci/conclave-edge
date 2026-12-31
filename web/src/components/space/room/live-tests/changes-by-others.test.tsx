import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { type ModelsCatalog } from "@/lib/api";
import { DEFAULT_USER_PREFERENCES, UserPreferencesContext } from "@/lib/account/preferences";
import { clearPendingSends } from "@/lib/rooms/pending-sends/clear-pending-sends";
import { SpaceContext } from "@/lib/rooms/space-context";
import { FakeSocket } from "@/test/fake-socket";
import { SpaceView } from "../SpaceView";
import { open, room, sent, setTasks } from "./setup";

it("sends no OpenRouter model once an admin moved to Bedrock, whether it was picked here or saved as the default", async () => {
  const catalog = (provider: "openrouter" | "bedrock", id: string, name: string): ModelsCatalog => ({
    provider,
    default_model: id,
    specialist_model: id,
    models: [id, `${id}-two`].map((m, i) => ({
      id: m,
      name: i ? `${name} Two` : name,
      group: "Lab",
      note: "",
      reasoning: false,
      thinking_levels: ["off"],
    })),
  });
  const openrouter = catalog("openrouter", "lab/one", "Router One");
  const arn = "arn:aws:bedrock:us-east-1:123456789012:application-inference-profile/a1b2c3d4e5f6";
  const bedrock = catalog("bedrock", arn, "Team Sonnet");
  const sent: Record<string, unknown>[] = [];
  const before = globalThis.fetch as unknown as (input: string, init?: RequestInit) => Promise<Response>;
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    if (new URL(input, "http://x").pathname === "/api/spaces/s1/send")
      sent.push(JSON.parse(String(init?.body)));
    return before(input, init);
  });
  const say = async (text: string) => {
    const box = (await screen.findByRole("textbox")) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: text } });
    await act(async () => void fireEvent.keyDown(box, { key: "Enter" }));
  };
  setTasks([]);
  for (const picked of [true, false]) {
    localStorage.clear();
    sent.length = 0;
    if (picked)
      localStorage.setItem(
        "conclave.threadModel.ana.s1",
        JSON.stringify({ provider: "openrouter", modelId: "lab/one-two", thinkingLevel: null }),
      );
    const preferences = {
      ...DEFAULT_USER_PREFERENCES,
      ...(picked ? {} : { default_model: "lab/one-two", extras: { default_model_provider: "openrouter" } }),
    };
    const page = (models: ModelsCatalog) => (
      <UserPreferencesContext
        value={{ preferences, loaded: true, updatePreferences: async () => preferences } as never}
      >
        {room("s1", models)}
      </UserPreferencesContext>
    );
    const view = render(page(openrouter));
    const model = () => screen.getByRole("button", { name: "Choose model for this thread" }).textContent;
    await waitFor(() => expect(model()).toBe("Router One Two"));
    view.rerender(page(bedrock));
    await waitFor(() => expect(model()).toBe("Team Sonnet"));
    await say("Hello");
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.model_id ?? null).toBeNull();
    view.unmount();
    clearPendingSends();
  }
});

it("closes a question for everybody as soon as one person has answered it", async () => {
  setTasks([]);
  open();
  await waitFor(() => expect(FakeSocket.all.length).toBeGreaterThan(0));
  const ask = (more: object = {}) => ({
    messages: [
      {
        message_id: "m_q",
        epoch: 1,
        author: "agent:lead",
        kind: "question",
        task_id: "t1",
        created_at: "2026-12-27T10:00:00Z",
        body: {
          question_id: "q1",
          status: "pending",
          spec: { kind: "yes_no", question: "Send it?", why: "W", yes_label: "Send", no_label: "Wait" },
          ...more,
        },
      },
    ],
  });
  await act(async () => FakeSocket.last().receive(ask()));
  expect(await screen.findByRole("button", { name: "Send" })).toBeTruthy();
  await act(async () =>
    FakeSocket.last().receive(
      ask({ status: "answered", answer_text: "Wait", answered_by_name: "Ben Okafor", via: "card" }),
    ),
  );
  expect(await screen.findByText(/Ben Okafor answered/, { selector: "p" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
});

it("ignores unchanged WS approvals/files snapshots and refreshes spaces only on actual approval changes", async () => {
  setTasks([]);
  const onRefreshSpaces = vi.fn();
  render(
    <SpaceContext value={{ spaceId: "s1", me: "ana" }}>
      <SpaceView
        spaceId="s1"
        me="ana"
        allSpaces={[]}
        onSelectSpace={() => {}}
        onRefreshSpaces={onRefreshSpaces}
        onOpenTask={() => {}}
        onLeftSpace={() => {}}
        onAuthExpired={() => {}}
      />
    </SpaceContext>,
  );
  await waitFor(() => expect(FakeSocket.all.length).toBeGreaterThan(0));

  await act(async () => FakeSocket.last().receive({ approvals: [], files: [], memories: [] }));
  expect(onRefreshSpaces).not.toHaveBeenCalled();

  const apr = {
    approval_id: "apr_1",
    task_id: "t1",
    space_id: "s1",
    approver: "ana",
    tool: "actions.email_send",
    status: "pending",
    summary: {},
  };
  await act(async () => FakeSocket.last().receive({ approvals: [apr] }));
  expect(onRefreshSpaces).toHaveBeenCalledTimes(1);
  await act(async () => FakeSocket.last().receive({ approvals: [apr] }));
  expect(onRefreshSpaces).toHaveBeenCalledTimes(1);

  await act(async () => FakeSocket.last().receive({ approvals: [{ ...apr, status: "approved" }] }));
  expect(onRefreshSpaces).toHaveBeenCalledTimes(2);
});
