import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { rebaseForm } from "@/lib/interface/form-merge";
import { notificationsApi } from "@/lib/notifications/notifications-api";
import { api, type ApprovalPolicy, type ChannelBinding, type Space } from "@/lib/api";
import { AdminApprovalsTab } from "../approvals/AdminApprovalsTab";
import { AdminBridgesTab } from "../bridges/AdminBridgesTab";
import { channelIdFrom } from "../bridges/BridgeEditorModal";
import "./setup";

vi.mock("@/lib/interface/confirm", () => ({ confirmDialog: vi.fn() }));

describe("saving an approval rule", () => {
  const rule = (more: Partial<ApprovalPolicy> = {}): ApprovalPolicy => ({
    policy_id: "p1",
    name: "Emails",
    description: "",
    owner_tier: "platform",
    division_id: null,
    space_kind: null,
    space_id: null,
    tool_pattern: "docs.read",
    require_when_untrusted_only: false,
    label_groups: ["g-gone"],
    arg_rules: { min_recipients: 7, external_domain: true, subject_regex: "^Deal", other: 1 },
    stages: [{ role: "requester" }],
    ttl_minutes: 90,
    enabled: true,
    version: 1,
    ...more,
  });
  const edit = async (p: ApprovalPolicy) => {
    vi.spyOn(api, "approvalRoles").mockResolvedValue([]);
    vi.spyOn(api, "groupNames").mockResolvedValue([{ group_id: "g-credit", display_name: "Credit" }]);
    const save = vi.spyOn(api, "saveApprovalPolicy").mockResolvedValue({} as never);
    render(
      <AdminApprovalsTab
        policies={[p]}
        divisions={[]}
        spaces={[]}
        isPlatform
        isCompliance={false}
        adminDivisions={[]}
        onChanged={() => {}}
      />,
    );
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Edit" })));
    return {
      save,
      submit: () => act(async () => void fireEvent.submit(document.getElementById("policy-editor-form")!)),
    };
  };

  it("keeps everything it was opened with", async () => {
    const { save, submit } = await edit(rule());
    expect(screen.getByText(/Now the pattern \^Deal/)).toBeTruthy();
    await submit();
    expect(save.mock.calls[0]![0]).toMatchObject({
      tool_pattern: "docs.read",
      label_groups: ["g-gone"],
      arg_rules: rule().arg_rules,
      ttl_minutes: 90,
    });
  });

  it("writes conditions picked in the form", async () => {
    const { save, submit } = await edit(rule({ arg_rules: {}, label_groups: [] }));
    const pick = (label: string, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    pick("Tool", "crm.*");
    pick("It goes to", "10");
    pick("Where it goes", "one");
    pick("Email domain", "rival.example");
    pick("The subject has the words", "Q4 (draft)");
    fireEvent.click(screen.getByRole("checkbox", { name: "Credit" }));
    await submit();
    expect(save.mock.calls[0]![0]).toMatchObject({
      tool_pattern: "crm.*",
      label_groups: ["g-credit"],
      arg_rules: {
        min_recipients: 10,
        external_domain: "rival.example",
        subject_regex: String.raw`Q4 \(draft\)`,
      },
    });
  });
});

describe("saving a Teams channel", () => {
  it("shows who is really on each line after one is removed, and saves that", async () => {
    vi.spyOn(notificationsApi, "adminChannels").mockResolvedValue({
      channels: [],
      policies: [],
      can_edit: true,
    } as never);
    vi.spyOn(api, "peopleById").mockImplementation(
      async ([id]) =>
        [{ principal_id: id, display_name: { ana: "Ana Reyes", ben: "Ben Okafor" }[id!] }] as never,
    );
    const patch = vi.spyOn(api, "patchChannelBinding").mockResolvedValue({} as never);
    const binding = {
      binding_id: "b1",
      space_id: "s1",
      provider: "teams",
      external_channel_id: "19:x",
      external_channel_name: "Desk",
      webhook_url: "",
      allowed_external_users: { U1: "ana", U2: "ben" },
      post_agent_answers: true,
      post_approvals: true,
      enabled: true,
      created_by: "ana",
      created_at: "",
    } as ChannelBinding;
    render(
      <AdminBridgesTab
        bindings={[binding]}
        spaces={[{ space_id: "s1", name: "Desk", kind: "division" } as Space]}
        onChanged={() => {}}
      />,
    );
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Edit" })));
    expect(screen.getByText("Ana Reyes")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove line 1" }));
    expect(screen.queryByText("Ana Reyes")).toBeNull();
    expect(screen.getByText("Ben Okafor")).toBeTruthy();
    await act(async () => void fireEvent.submit(document.getElementById("bridge-editor-form")!));
    expect(patch).toHaveBeenCalledWith(
      "b1",
      expect.objectContaining({ allowed_external_users: { U2: "ben" } }),
    );
  });

  it("takes the channel's ID out of its link", () => {
    expect(
      channelIdFrom("https://teams.microsoft.com/l/channel/19%3Aabc%40thread.tacv2/General?groupId=1"),
    ).toBe("19:abc@thread.tacv2");
    expect(channelIdFrom("19:abc@thread.tacv2")).toBe("19:abc@thread.tacv2");
  });
});

it("puts two admins' edits of one list together", () => {
  expect(rebaseForm({ off: ["a", "b"] }, { off: ["a", "mine"] }, { off: ["a", "b", "theirs"] })).toEqual({
    off: ["a", "theirs", "mine"],
  });
});
