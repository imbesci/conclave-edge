import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { Artifact, RoomMemory, SpaceDetail, SpaceTaskSummary } from "@/lib/api";
import { FeaturesProvider } from "@/lib/feature-flags";
import { ScenarioChatCard } from "../scenarios/ScenarioCard";
import { SpaceAside } from "./SpaceAside";

const mockConfirmDialog = vi.fn(async () => true);
vi.mock("@/lib/confirm", () => ({
  confirmDialog: (...args: unknown[]) => mockConfirmDialog(...args),
}));

vi.mock("@/lib/grids", () => ({
  gridsApi: {
    listRoomFiles: vi.fn(async () => ({ files: [] })),
  },
}));

const mockSettingState = {
  setting: {
    space_id: "sp_1",
    mode: "off" as "off" | "on" | "required",
    floor: "off" as "off" | "on" | "required",
    effective: "off" as "off" | "on" | "required",
    can_change: true,
  },
  loading: false,
  error: null as string | null,
};

vi.mock("@/lib/verification", () => ({
  MODE_LABELS: { off: "Off", on: "Every answer", required: "Before send" },
  useRoomVerificationSetting: () => ({
    setting: mockSettingState.setting,
    loading: mockSettingState.loading,
    error: mockSettingState.error,
    reload: vi.fn(),
    saveMode: vi.fn(async (mode: string) => ({
      space_id: "sp_1",
      mode,
      floor: mockSettingState.setting.floor,
      effective: mode,
      can_change: mockSettingState.setting.can_change,
    })),
  }),
}));

const space = {
  space_id: "sp_1",
  kind: "personal",
  name: "Q4 Covenant Analysis",
  current_epoch: 1,
  member: true,
  members: ["ana"],
  people: [{ principal_id: "ana", display_name: "Ana Reyes" }],
} as unknown as SpaceDetail;

const files: Artifact[] = [
  {
    artifact_id: "a1",
    name: "Northwind_Credit_Agr.pdf",
    kind: "pdf",
    size_bytes: 120000,
    created_at: "2026-12-25T00:00:00Z",
    task_id: null,
  },
  {
    artifact_id: "a2",
    name: "Covenant Headroom",
    kind: "scenario",
    size_bytes: 4000,
    created_at: "2026-12-25T00:00:00Z",
    task_id: null,
    can_remove: true,
    meta: {
      kind: "scenario",
      headline: [{ label: "Pro-forma", text: "4.13x" }],
    },
  },
];

const memories: RoomMemory[] = [
  {
    memory_id: "mem_1",
    title: "EBITDA definition",
    body: "Use LTM adjusted EBITDA excluding one-time restructuring costs.",
    created_by: "ana",
    created_at: "2026-12-25T00:00:00Z",
  } as RoomMemory,
];

const tasks: SpaceTaskSummary[] = [
  {
    task_id: "t_1",
    status: "done",
    prompt: "Compare Q4 net leverage against maintenance covenant",
    requested_by: "ana",
    thread_root_id: null,
  },
];

function renderAside(overrides: Partial<Parameters<typeof SpaceAside>[0]> = {}, features: Record<string, boolean> = {}) {
  return render(
    <FeaturesProvider features={features}>
      <SpaceAside
        space={space}
        files={files}
        memories={memories}
        tasks={tasks}
        approvals={[]}
        presence={[]}
        bindings={[]}
        onOpenArtifact={vi.fn()}
        onCompareFiles={vi.fn()}
        onAttachArtifactToSandbox={vi.fn()}
        onOpenTask={vi.fn()}
        onUploadFiles={vi.fn()}
        onOpenInvite={vi.fn()}
        onMemoriesChanged={vi.fn()}
        onRemoveScenario={vi.fn(async () => {})}
        onBindingsChanged={vi.fn()}
        onApprovalsChanged={vi.fn()}
        {...overrides}
      />
    </FeaturesProvider>,
  );
}

it("lists open questions, and shows them in the chat", () => {
  const onShowMessage = vi.fn();
  const asked = {
    message_id: "m_q", epoch: 1, author: "agent:lead", kind: "question" as const, task_id: "t_1", created_at: "2026-12-27T10:00:00Z",
    body: { question_id: "q1", status: "pending", spec: { kind: "text", question: "Who is it for?" } },
  };
  renderAside({ questions: [asked], onShowMessage });
  expect(screen.getByRole("tab", { name: /1 waiting for an answer/ })).toBeTruthy();
  expect(screen.getByText("Who is it for?")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Show in chat" }));
  expect(onShowMessage).toHaveBeenCalledWith("m_q");
});

describe("Tabbed Floating Sidecard (SpaceAside)", () => {
  it("shows Overview with sources, calculators, pinned notes, and bottom Answer checking, and switches to Files and Runs tabs", () => {
    const onOpenTask = vi.fn();
    renderAside({ onOpenTask }, { "verification.answers": true });

    // Overview shows files (with link-btn for E2E compatibility), calculators separately, pinned notes, and bottom-docked verification switch
    expect(screen.getByTestId("conclave-aside-files").textContent).toContain("Northwind_Credit_Agr.pdf");
    expect(screen.getByTestId("conclave-aside-files").querySelector("button.aside-file-main.link-btn")).toBeTruthy();
    expect(screen.getByTestId("conclave-aside-files").textContent).not.toContain("Covenant Headroom");
    expect(screen.getByText("Covenant Headroom")).toBeTruthy();
    expect(screen.getByText("4.13x")).toBeTruthy();
    expect(screen.getByText("EBITDA definition")).toBeTruthy();
    expect(screen.getByTestId("conclave-room-verification-setting")).toBeTruthy();
    expect(screen.getByRole("switch", { name: "Turn on automatic answer checking" })).toBeTruthy();

    // Keyboard navigation across tablist (ArrowRight / End / Home)
    const overviewTab = screen.getByRole("tab", { name: /Overview/i });
    expect(overviewTab.getAttribute("aria-controls")).toBe("aside-panel-overview");
    fireEvent.keyDown(overviewTab, { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: /Files/i }).getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(screen.getByRole("tab", { name: /Files/i }), { key: "End" });
    expect(screen.getByRole("tab", { name: /Runs/i }).getAttribute("aria-selected")).toBe("true");

    // Open a run from Runs tab
    const runBtn = screen.getByText("Compare Q4 net leverage against maintenance covenant");
    fireEvent.click(runBtn);
    expect(onOpenTask).toHaveBeenCalledWith("t_1");

    // Home returns to Overview
    fireEvent.keyDown(screen.getByRole("tab", { name: /Runs/i }), { key: "Home" });
    expect(screen.getByRole("tab", { name: /Overview/i }).getAttribute("aria-selected")).toBe("true");
  });

  it("says nothing about answer checking while that is off for everybody", () => {
    renderAside();
    expect(screen.queryByTestId("conclave-room-verification-setting")).toBeNull();
  });

  it("shows a locked status pill instead of a fake switch when answer checking is required", () => {
    mockSettingState.setting = {
      space_id: "sp_1",
      mode: "required",
      floor: "required",
      effective: "required",
      can_change: false,
    };
    try {
      renderAside();
      expect(screen.queryByRole("switch")).toBeNull();
      expect(screen.getByRole("button", { name: "Required" })).toBeTruthy();
    } finally {
      mockSettingState.setting = {
        space_id: "sp_1",
        mode: "off",
        floor: "off",
        effective: "off",
        can_change: true,
      };
    }
  });

  it("auto-switches back to Overview when focusNoteId targets a pinned note", () => {
    const { rerender } = renderAside();
    fireEvent.click(screen.getByRole("tab", { name: /Runs/i }));
    expect(screen.queryByText("EBITDA definition")).toBeNull();

    rerender(
      <FeaturesProvider features={{}}>
        <SpaceAside
          space={space}
          files={files}
          memories={memories}
          focusNoteId="mem_1"
          tasks={tasks}
          approvals={[]}
          presence={[]}
          bindings={[]}
          onOpenArtifact={vi.fn()}
          onCompareFiles={vi.fn()}
          onAttachArtifactToSandbox={vi.fn()}
          onOpenTask={vi.fn()}
          onUploadFiles={vi.fn()}
          onOpenInvite={vi.fn()}
          onMemoriesChanged={vi.fn()}
          onRemoveScenario={vi.fn(async () => {})}
          onBindingsChanged={vi.fn()}
          onApprovalsChanged={vi.fn()}
        />
      </FeaturesProvider>,
    );
    expect(screen.getByText("EBITDA definition")).toBeTruthy();
  });

  it("confirms and invokes onRemoveScenario when removing a linked calculator, and hides remove when not allowed or closed", async () => {
    mockConfirmDialog.mockResolvedValueOnce(true);
    const onRemoveScenario = vi.fn(async () => {});
    const { rerender } = renderAside({ onRemoveScenario });

    const removeBtn = screen.getByRole("button", { name: "Remove Covenant Headroom from room" });
    fireEvent.click(removeBtn);

    await waitFor(() => {
      expect(mockConfirmDialog).toHaveBeenCalledTimes(1);
      expect(onRemoveScenario).toHaveBeenCalledWith(expect.objectContaining({ artifact_id: "a2" }));
    });

    // Hidden when can_remove is false or missing (L10 rollout safety)
    rerender(
      <FeaturesProvider features={{}}>
        <SpaceAside
          space={space}
          files={files.map((f) => (f.artifact_id === "a2" ? { ...f, can_remove: false } : f))}
          memories={memories}
          tasks={tasks}
          approvals={[]}
          presence={[]}
          bindings={[]}
          onOpenArtifact={vi.fn()}
          onCompareFiles={vi.fn()}
          onAttachArtifactToSandbox={vi.fn()}
          onOpenTask={vi.fn()}
          onUploadFiles={vi.fn()}
          onOpenInvite={vi.fn()}
          onMemoriesChanged={vi.fn()}
          onRemoveScenario={vi.fn(async () => {})}
          onBindingsChanged={vi.fn()}
          onApprovalsChanged={vi.fn()}
        />
      </FeaturesProvider>,
    );
    expect(screen.queryByRole("button", { name: "Remove Covenant Headroom from room" })).toBeNull();

    rerender(
      <FeaturesProvider features={{}}>
        <SpaceAside
          space={space}
          files={files.map((f) => (f.artifact_id === "a2" ? { ...f, can_remove: undefined } : f))}
          memories={memories}
          tasks={tasks}
          approvals={[]}
          presence={[]}
          bindings={[]}
          onOpenArtifact={vi.fn()}
          onCompareFiles={vi.fn()}
          onAttachArtifactToSandbox={vi.fn()}
          onOpenTask={vi.fn()}
          onUploadFiles={vi.fn()}
          onOpenInvite={vi.fn()}
          onMemoriesChanged={vi.fn()}
          onRemoveScenario={vi.fn(async () => {})}
          onBindingsChanged={vi.fn()}
          onApprovalsChanged={vi.fn()}
        />
      </FeaturesProvider>,
    );
    expect(screen.queryByRole("button", { name: "Remove Covenant Headroom from room" })).toBeNull();

    // Hidden when room is closed
    rerender(
      <FeaturesProvider features={{}}>
        <SpaceAside
          space={{ ...space, closed_at: "2026-12-28T00:00:00Z" } as unknown as SpaceDetail}
          files={files}
          memories={memories}
          tasks={tasks}
          approvals={[]}
          presence={[]}
          bindings={[]}
          onOpenArtifact={vi.fn()}
          onCompareFiles={vi.fn()}
          onAttachArtifactToSandbox={vi.fn()}
          onOpenTask={vi.fn()}
          onUploadFiles={vi.fn()}
          onOpenInvite={vi.fn()}
          onMemoriesChanged={vi.fn()}
          onRemoveScenario={vi.fn(async () => {})}
          onBindingsChanged={vi.fn()}
          onApprovalsChanged={vi.fn()}
        />
      </FeaturesProvider>,
    );
    expect(screen.queryByRole("button", { name: "Remove Covenant Headroom from room" })).toBeNull();
  });

  it("renders removed chat cards without action buttons or headline figures (M6)", () => {
    render(<ScenarioChatCard artifact={files[1]!} removed onInspectDetails={vi.fn()} />);
    expect(screen.getByText("Covenant Headroom")).toBeTruthy();
    expect(screen.getByText("Removed from this room")).toBeTruthy();
    expect(screen.queryByText("4.13x")).toBeNull();
    expect(screen.queryByRole("button", { name: /Open calculator/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /Details/i })).toBeNull();
  });
});
