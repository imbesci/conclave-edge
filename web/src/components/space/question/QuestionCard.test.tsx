import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { api, ApiError, type Message } from "@/lib/api";
import { clearDrafts } from "@/lib/rooms/drafts";
import type { AgentQuestion, QuestionAnswer, QuestionSpec } from "@/lib/questions/question-types";
import { SpaceContext } from "@/lib/rooms/space-context";
import { MessageRow } from "../feed/Feed";
import { QuestionCard } from "./QuestionCard";

const options = (...labels: string[]) =>
  labels.map((label, i) => ({ id: `o${i + 1}`, label, description: "" }));
const SPECS: Record<string, QuestionSpec> = {
  yes_no: {
    kind: "yes_no",
    question: "Send the draft to the client?",
    why: "It changes the tone.",
    yes_label: "Send it",
    no_label: "Keep it",
    recommended: { yes: false },
    recommended_reason: "The figures are not final",
  },
  pick_one: {
    kind: "pick_one",
    question: "Which currency?",
    why: "The files use two.",
    options: options("USD", "EUR"),
    recommended: { option: "o2" },
    recommended_reason: "The loan is in EUR",
  },
  pick_several: {
    kind: "pick_several",
    question: "Which regions?",
    why: "W",
    options: options("North", "South", "West"),
    min_picks: 1,
    max_picks: 2,
  },
  rank: {
    kind: "rank",
    question: "What matters most?",
    why: "W",
    options: options("Price", "Speed", "Risk"),
    recommended: { order: ["o3", "o1", "o2"] },
  },
  compare: {
    kind: "compare",
    question: "Which structure?",
    why: "W",
    points: ["Cost", "Time"],
    options: [
      { id: "o1", label: "Bond", values: ["2%", "6 weeks"] },
      { id: "o2", label: "Loan", values: ["3%", "2 weeks"] },
    ],
    recommended: { option: "o1" },
  },
  text: {
    kind: "text",
    question: "Who is it for?",
    why: "W",
    long: false,
    max_length: 200,
    example: "the credit committee",
  },
  number: {
    kind: "number",
    question: "Which growth rate?",
    why: "W",
    unit: "%",
    min: "0",
    max: "12.5",
    decimals: 1,
    recommended: { number: "4.5" },
  },
  assumptions: {
    kind: "assumptions",
    question: "Are these right?",
    why: "W",
    recommended: {
      items: [
        { id: "a1", keep: true },
        { id: "a2", keep: true },
      ],
    },
    assumptions: [
      { id: "a1", text: "Tax rate", value: "25%", source: "10-K" },
      { id: "a2", text: "Year end", value: "June", source: "" },
    ],
  },
};
SPECS.questionnaire = {
  kind: "questionnaire",
  question: "Before I build the model",
  why: "W",
  questions: [
    { id: "q1", required: true, ...SPECS.pick_one! },
    { id: "q2", required: true, ...SPECS.number!, recommended: null },
    { id: "q3", required: false, ...SPECS.text! },
  ],
};

const question = (kind: string, more: Partial<AgentQuestion> = {}): AgentQuestion => ({
  question_id: "q_1",
  status: "pending",
  spec: SPECS[kind]!,
  expires_at: "2027-01-01T10:00:00Z",
  ...more,
});
const answered = (more: Partial<AgentQuestion> = {}) =>
  question("pick_one", {
    status: "answered",
    answer_text: "EUR",
    answered_by: "ben",
    answered_by_name: "Ben Okafor",
    via: "card",
    settled_at: "2026-12-27T10:00:00Z",
    ...more,
  });
const card = (q: AgentQuestion, me = "ana", closed = false) => (
  <SpaceContext value={{ spaceId: "s1", me, closed }}>
    <QuestionCard question={q} />
  </SpaceContext>
);
let sent: ReturnType<typeof vi.spyOn>;
const press = (name: string | RegExp) =>
  act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const choose = (name: string | RegExp, role = "radio") => fireEvent.click(screen.getByRole(role, { name }));
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const part = (name: RegExp) => within(screen.getByRole("group", { name }));
const expectSent = (answer: QuestionAnswer) => expect(sent.mock.calls).toEqual([["q_1", answer]]);

beforeEach(() => {
  sessionStorage.clear();
  sent = vi.spyOn(api, "answerQuestion").mockResolvedValue(answered());
});
afterEach(() => vi.restoreAllMocks());

it("says what is asked and why, and never sends the recommendation by itself", async () => {
  render(card(question("pick_one")));
  expect(screen.getByRole("group", { name: "Which currency?" })).toBeTruthy();
  expect(screen.getByText("The files use two.")).toBeTruthy();
  expect(screen.getByText(/Recommended: EUR — The loan is in EUR/)).toBeTruthy();
  expect((screen.getByRole("radio", { name: /EUR/ }) as HTMLInputElement).checked).toBe(false);
  await press("Send answer");
  expect(sent).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).toBe("Choose an option.");
});

it("yes or no: one click on words of its own", async () => {
  render(card(question("yes_no")));
  await press(/Keep it/);
  expectSent({ yes: false });
});

it("pick one: an option", async () => {
  render(card(question("pick_one")));
  choose("USD");
  await press("Send answer");
  expectSent({ option: "o1" });
});

it("pick one: Other, in the person's own words", async () => {
  render(card(question("pick_one")));
  choose("Other");
  await press("Send answer");
  expect(sent).not.toHaveBeenCalled();
  type("Your own answer", "Swiss francs");
  await press("Send answer");
  expectSent({ other: "Swiss francs" });
});

it("pick several: no more than allowed", async () => {
  render(card(question("pick_several")));
  choose("North", "checkbox");
  choose("West", "checkbox");
  expect((screen.getByRole("checkbox", { name: "South" }) as HTMLInputElement).disabled).toBe(true);
  await press("Send answer");
  expectSent({ options: ["o1", "o3"] });
});

it("pick several: none of them, where that is allowed", async () => {
  render(card(question("pick_several", { spec: { ...SPECS.pick_several!, min_picks: 0 } })));
  choose("None of these", "checkbox");
  await press("Send answer");
  expectSent({ options: [] });
});

it("rank: with buttons, keeping the focus on the row and saying where it went", async () => {
  render(card(question("rank")));
  fireEvent.click(screen.getByRole("button", { name: "Move Speed up" }));
  expect(screen.getByText("Speed is now 1 of 3.")).toBeTruthy();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Move Speed down" }));
  await press("Send this order");
  expectSent({ order: ["o2", "o1", "o3"] });
});

it("rank: the order shown can be sent as it is, and a recommended one filled in", async () => {
  render(card(question("rank")));
  await press("Fill this in");
  expect(sent).not.toHaveBeenCalled();
  await press("Send this order");
  expectSent({ order: ["o3", "o1", "o2"] });
});

it("compare: options on the same points", async () => {
  render(card(question("compare")));
  expect(screen.getAllByText("Cost")).toHaveLength(2);
  expect(screen.getByText("6 weeks")).toBeTruthy();
  choose("Loan");
  await press("Send answer");
  expectSent({ option: "o2" });
});

it("written answer", async () => {
  render(card(question("text")));
  expect(screen.getByPlaceholderText("For example: the credit committee")).toBeTruthy();
  type("Who is it for?", "  The board ");
  await press("Send answer");
  expectSent({ text: "The board" });
});

it.each([
  ["1,000", "Enter a plain number"],
  ["13", "The most is 12.5 %."],
  ["-1", "The least is 0 %."],
  ["4.25", "At most 1 decimal is"],
])("number: %s is refused with the reason", async (value, reason) => {
  render(card(question("number")));
  type(/Which growth rate/, value);
  await press("Send answer");
  expect(sent).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).toContain(reason);
});

it("number: within its limits", async () => {
  render(card(question("number")));
  type(/Which growth rate/, "12.5");
  await press("Send answer");
  expectSent({ number: "12.5" });
});

it("assumptions: all correct in one click", async () => {
  render(card(question("assumptions")));
  await press("All correct");
  expectSent({
    items: [
      { id: "a1", keep: true },
      { id: "a2", keep: true },
    ],
  });
});

it("assumptions: one corrected", async () => {
  render(card(question("assumptions")));
  fireEvent.click(part(/Tax rate/).getByRole("radio", { name: "Correct" }));
  fireEvent.click(part(/Year end/).getByRole("radio", { name: "Not right" }));
  expect(screen.queryByRole("button", { name: "All correct" })).toBeNull();
  type("What is right for “Year end”", "December");
  await press("Send corrections");
  expectSent({
    items: [
      { id: "a1", keep: true },
      { id: "a2", correction: "December" },
    ],
  });
});

it.each(Object.keys(SPECS))("%s: the agent can be left to decide", async (kind) => {
  render(card(question(kind)));
  await press(/^You decide/);
  expectSent({ you_decide: true });
});

it("questionnaire: required questions are named, and all answers go together", async () => {
  render(card(question("questionnaire")));
  fireEvent.click(part(/Which currency/).getByRole("radio", { name: /EUR/ }));
  await press("Send answers");
  expect(sent).not.toHaveBeenCalled();
  expect(part(/Which growth rate/).getByRole("alert").textContent).toBe("This question needs an answer.");
  expect(document.activeElement).toBe(screen.getByLabelText(/Which growth rate/));
  fireEvent.click(part(/Which growth rate/).getByRole("checkbox", { name: "You decide" }));
  await press("Send answers");
  expectSent({ answers: { q1: { option: "o2" }, q2: { you_decide: true } } });
});

it("questionnaire: a half-filled form survives a reload, for this person only, until sign-out", () => {
  const first = render(card(question("questionnaire")));
  type("Who is it for?", "The board");
  first.unmount();
  const second = render(card(question("questionnaire")));
  expect((screen.getByLabelText("Who is it for?") as HTMLInputElement).value).toBe("The board");
  second.unmount();
  const other = render(card(question("questionnaire"), "ben"));
  expect((screen.getByLabelText("Who is it for?") as HTMLInputElement).value).toBe("");
  other.unmount();
  clearDrafts();
  render(card(question("questionnaire")));
  expect((screen.getByLabelText("Who is it for?") as HTMLInputElement).value).toBe("");
});

it("shows the answer once sent, puts the focus there and forgets the form", async () => {
  render(card(question("pick_one")));
  choose(/EUR/);
  screen.getByRole("button", { name: "Send answer" }).focus();
  await press("Send answer");
  expect(screen.getByText(/Ben Okafor answered/, { selector: "p" })).toBeTruthy();
  expect(screen.queryByText("Your answer was not sent.")).toBeNull();
  expect(screen.queryByRole("button")).toBeNull();
  expect(document.activeElement?.textContent).toContain("EUR");
  expect(sessionStorage.length).toBe(0);
});

it("tells who was first to somebody who answers too late", async () => {
  sent.mockRejectedValue(
    new ApiError(409, "Ben Okafor already answered.", {
      error: "question_settled",
      reason: "…",
      card: answered(),
    }),
  );
  render(card(question("pick_one")));
  choose("USD");
  await press("Send answer");
  expect(screen.getByText(/Ben Okafor answered/, { selector: "p" })).toBeTruthy();
  expect(screen.getByText("Your answer was not sent.")).toBeTruthy();
});

it("closes in front of somebody still filling it in when another person answers", () => {
  const { rerender } = render(card(question("pick_one")));
  choose("USD");
  rerender(card(answered()));
  expect(screen.queryByRole("radio")).toBeNull();
  expect(screen.getByText("Your answer was not sent.")).toBeTruthy();
});

it("shows what the server refuses at the question it is about, and keeps the form", async () => {
  sent.mockRejectedValue(
    new ApiError(422, "Too much.", { error: "invalid_answer", reason: "Too much.", question: "q2" }),
  );
  render(card(question("questionnaire")));
  fireEvent.click(part(/Which currency/).getByRole("radio", { name: /USD/ }));
  type(/Which growth rate/, "3");
  await press("Send answers");
  expect(part(/Which growth rate/).getByRole("alert").textContent).toBe("Too much.");
  expect((screen.getByLabelText(/Which growth rate/) as HTMLInputElement).value).toBe("3");
});

it("can be sent again after the connection failed", async () => {
  sent.mockRejectedValueOnce(new Error("Failed to fetch"));
  render(card(question("pick_one")));
  choose("USD");
  await press("Send answer");
  expect(screen.getByRole("alert").textContent).toContain("Your answer was not sent.");
  await press("Send answer");
  expect(sent).toHaveBeenCalledTimes(2);
});

it.each([
  [{ via: "message" as const }, "Ben Okafor answered in the conversation"],
  [{ status: "expired" as const, via: "deadline" as const }, "went on with its recommendation"],
  [{ status: "expired" as const, via: "deadline" as const, answer_text: null }, "so the run ended"],
  [
    { status: "withdrawn" as const, via: "feature_off" as const, answer_text: null },
    "Questions were turned off",
  ],
  [
    { status: "cancelled" as const, via: "run_ended" as const, answer_text: null },
    "The run ended before anyone answered",
  ],
])("says how a question ended: %o", (more, words) => {
  render(card(answered(more)));
  expect(screen.getByText(new RegExp(words))).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
});

it("can't be answered in a closed room", () => {
  render(card(question("pick_one"), "ana", true));
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.getByText(/This room is closed/)).toBeTruthy();
});

it("is a card in the feed", () => {
  const message: Message = {
    message_id: "m1",
    epoch: 1,
    author: "agent:lead",
    kind: "question",
    task_id: "t1",
    created_at: "2026-12-27T10:00:00Z",
    body: question("yes_no"),
  };
  render(<MessageRow message={message} me="ben" people={[]} files={[]} />);
  expect(screen.getByRole("button", { name: "Send it" })).toBeTruthy();
});
