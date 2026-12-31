import { act, fireEvent, render, screen } from "@testing-library/react";
import { toast } from "sonner";
import { describe, expect, it, vi } from "vitest";
import { api, type Division, type DivisionChoices } from "@/lib/api";
import { AdminDivisionsTab } from "../divisions/AdminDivisionsTab";
import "./setup";

vi.mock("@/lib/interface/confirm", () => ({ confirmDialog: vi.fn() }));

describe("saving a division", () => {
  const division = (more: Partial<Division> = {}): Division => ({
    division_id: "credit",
    display_name: "Credit",
    group_ids: ["g-credit"],
    enabled_tools: [],
    label_mode: "per_person",
    token_budget_per_task: 1000000,
    max_concurrent_tasks_per_room: 3,
    allow_cross_division_rooms: true,
    ...more,
  });

  const choices: DivisionChoices = {
    groups: [
      {
        group_id: "g-credit",
        display_name: "Credit",
        people: 12,
        also_in: [],
        known: true,
        rooms: ["Credit desk"],
      },
      {
        group_id: "g-md",
        display_name: "Credit MDs",
        people: 1,
        also_in: ["Equities"],
        known: true,
        rooms: [],
      },
    ],
    barriers: [],
  };
  const open = async (d: Division, more: Partial<React.ComponentProps<typeof AdminDivisionsTab>> = {}) => {
    vi.spyOn(api, "divisions").mockResolvedValue([d]);
    vi.spyOn(api, "divisionChoices").mockResolvedValue(choices);
    const patch = vi.spyOn(api, "patchDivision").mockResolvedValue(d);
    render(
      <AdminDivisionsTab
        divisions={[d]}
        divisionSpaces={[]}
        settingsIn={["credit"]}
        spacesIn={["credit"]}
        manageIn={["credit"]}
        mayRelax={false}
        onChanged={() => {}}
        {...more}
      />,
    );
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: /Edit division/ })));
    return patch;
  };
  const save = () => act(async () => void fireEvent.submit(document.getElementById("div-edit-form")!));
  const box = (name: string | RegExp) => screen.getByRole("checkbox", { name }) as HTMLInputElement;

  it("sends only the changes, and shows another admin's change first", async () => {
    const patch = await open(division());
    const list = vi.spyOn(api, "divisions").mockResolvedValue([division({ label_mode: "strict" })]);
    await save();
    expect(list).not.toHaveBeenCalled();
    const budget = screen.getByLabelText("Most one run may use") as HTMLSelectElement;
    fireEvent.change(budget, { target: { value: "500000" } });
    await save();
    expect(patch).not.toHaveBeenCalled();
    expect((screen.getByLabelText(/What agents may read/) as HTMLSelectElement).value).toBe("strict");
    expect(budget.value).toBe("500000");
    await save();
    expect(patch).toHaveBeenCalledWith("credit", { token_budget_per_task: 500000 });
  });

  it("picks groups from the directory, and keeps one a room relies on", async () => {
    const patch = await open(division());
    expect(box(/^Credit12 people · lets people into Credit desk/).disabled).toBe(true);
    fireEvent.click(box(/^Credit MDs/));
    await save();
    expect(patch).toHaveBeenCalledWith("credit", { group_ids: ["g-credit", "g-md"] });
  });

  it("picks tools by ticking them, and never saves an empty list as every tool", async () => {
    const patch = await open(division());
    const bad = vi.spyOn(toast, "error");
    expect(screen.queryByTestId("tool-picker")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Only the ones I tick" }));
    expect(["Client notes", "Research library", "Documents agents make"].map((n) => box(n).checked)).toEqual([
      true,
      true,
      true,
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Untick all" }));
    await save();
    expect(bad).toHaveBeenCalledWith("Tick at least one tool, or allow all of them.");
    expect(patch).not.toHaveBeenCalled();
    fireEvent.click(box("Client notes"));
    fireEvent.click(screen.getByRole("button", { name: /Research library/ }));
    fireEvent.click(box("Search documents"));
    await save();
    expect(patch).toHaveBeenCalledWith("credit", { enabled_tools: ["crm.*", "docs.search"] });
  });

  it("lets somebody who may only tighten take tools away, not add them", async () => {
    const patch = await open(division({ enabled_tools: ["docs.*"] }), { manageIn: [] });
    expect((screen.getByRole("radio", { name: /All tools/ }) as HTMLInputElement).disabled).toBe(true);
    expect(box("Client notes").disabled).toBe(true);
    expect(box(/^Credit MDs/).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /Research library/ }));
    fireEvent.click(box("Read a document"));
    await save();
    expect(patch).toHaveBeenCalledWith("credit", { enabled_tools: ["docs.search"] });
  });

  it("makes a room for groups picked from a list, and says nothing about barriers", async () => {
    vi.spyOn(api, "divisionChoices").mockResolvedValue(choices);
    const create = vi.spyOn(api, "createDivisionSpace").mockResolvedValue({} as never);
    render(
      <AdminDivisionsTab
        divisions={[division({ group_ids: ["g-credit", "g-md"] })]}
        divisionSpaces={[]}
        settingsIn={[]}
        spacesIn={["credit"]}
        manageIn={[]}
        mayRelax={false}
        onChanged={() => {}}
      />,
    );
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: /New room/ })));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Special situations" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Credit MDs" }));
    expect(screen.getByText("Anybody in both Credit and Credit MDs.")).toBeTruthy();
    await act(async () => void fireEvent.submit(document.getElementById("create-div-space-form")!));
    expect(create).toHaveBeenCalledWith("credit", {
      name: "Special situations",
      admission: [["g-credit", "g-md"]],
      label_mode: "per_person",
    });
  });
});
