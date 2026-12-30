import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "@/lib/api";
import { memoriesApi, type GovernedMemory, type MemoryDetail } from "@/lib/memories";
import { MemoryPreflightDrawer } from "../space/MemoryPreflightDrawer";
import { MemoriesView } from "./MemoriesView";

const settle = () => act(async () => void (await Promise.resolve()));

const samplePersonal: GovernedMemory = {
  memory_id: "mem_p1",
  scope: "personal",
  effective_scope: "personal",
  owner_id: "ana",
  kind: "preference",
  authority: "directive",
  status: "active",
  subject_key: "output.currency",
  keywords: ["USD", "millions"],
  title: "USD millions standard",
  body: "Always express currency values in USD millions.",
  version: 1,
  body_sha256: "abc123",
  label_ids: [],
  pinned: false,
  untrusted: false,
  shared_room_opt_in: true,
  origin: "human",
  created_by: "ana",
  created_at: "2026-12-29T12:00:00Z",
  updated_at: "2026-12-29T12:00:00Z",
  hit_count: 3,
  distinct_sessions: 1,
  graduation_ready: false,
  evidence_count: 1,
  can_edit: true,
  can_delete: true,
};

const sampleCandidate: GovernedMemory = {
  ...samplePersonal,
  memory_id: "mem_c1",
  status: "candidate",
  title: "Lead with EBITDA margin",
  body: "Start credit summaries with LTM EBITDA margin.",
  distinct_sessions: 2,
  graduation_ready: true,
  origin: "extractor",
};

const sampleDetail: MemoryDetail = {
  ...samplePersonal,
  evidence: [
    {
      evidence_id: "ev_1",
      memory_id: "mem_p1",
      kind: "quote",
      speaker_id: "ana",
      speaker_name: "Ana",
      quote: "Always express currency values in USD millions.",
      created_at: "2026-12-29T12:00:00Z",
    },
  ],
  versions: [
    {
      version_id: "mv_1",
      memory_id: "mem_p1",
      version: 1,
      title: samplePersonal.title,
      body: samplePersonal.body,
      body_sha256: "abc123",
      authority: "directive",
      kind: "preference",
      keywords: ["USD"],
      edited_by: "ana",
      edited_by_name: "Ana",
      change_note: "created",
      created_at: "2026-12-29T12:00:00Z",
    },
  ],
  shares: [],
  pending_requests: [],
};

describe("Memories Governance UI & Pre-Flight Inspector", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("renders MemoriesView tabs, candidate graduation button, and detail provenance", async () => {
    vi.spyOn(memoriesApi, "list").mockImplementation(async (params) => ({
      memories: params?.status === "candidate" ? [sampleCandidate] : [samplePersonal],
      autonomous_memory_enabled: true,
    }));
    vi.spyOn(memoriesApi, "listShares").mockResolvedValue({ incoming: [], outgoing: [] });
    vi.spyOn(memoriesApi, "listChangeRequests").mockResolvedValue([]);
    vi.spyOn(memoriesApi, "get").mockResolvedValue(sampleDetail);
    const confirmSpy = vi.spyOn(memoriesApi, "confirm").mockResolvedValue({ ...sampleCandidate, status: "active" });
    vi.spyOn(api, "divisions").mockResolvedValue([]);
    vi.spyOn(api, "people").mockResolvedValue([]);

    render(
      <MemoriesView
        me={{ principal_id: "ana", display_name: "Ana" }}
        spaces={[{ space_id: "sp_1", kind: "personal", name: "Personal", current_epoch: 1, member: true }]}
        navigate={() => {}}
      />,
    );
    await settle();

    expect(screen.getByText("USD millions standard")).toBeTruthy();

    // Open detail inspector and verify provenance section
    fireEvent.click(screen.getByText("USD millions standard"));
    await settle();
    expect(screen.getByText(/Why Conclave saved this/i)).toBeTruthy();

    // Switch to Suggested/Learning tab and confirm N>=2 candidate
    fireEvent.click(screen.getByRole("tab", { name: /Suggested/i }));
    await settle();
    expect(screen.getByText("Lead with EBITDA margin")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save across sessions" }));
    await settle();
    expect(confirmSpy).toHaveBeenCalledWith("mem_c1", undefined);
  });

  it("requires SHA-256 attestation checkbox in the Requests tab before enabling Approve (M14)", async () => {
    vi.spyOn(memoriesApi, "list").mockResolvedValue({ memories: [], autonomous_memory_enabled: true });
    vi.spyOn(memoriesApi, "listShares").mockResolvedValue({ incoming: [], outgoing: [] });
    vi.spyOn(memoriesApi, "listChangeRequests").mockResolvedValue([
      {
        request_id: "mcr_att_1",
        request_kind: "publish_division",
        source_memory_id: "mem_p1",
        source_scope: "personal",
        target_scope: "division",
        target_division_id: "div_1",
        target_division_name: "Credit",
        target_authority: "directive",
        target_kind: "procedure",
        snapshot_title: "Credit Margin Standard",
        snapshot_body: "Always show adjusted EBITDA margin.",
        snapshot_sha256: "deadbeef1234567890abcdef",
        snapshot_version: 1,
        rationale: "Desk standard",
        requested_by: "ben",
        requested_by_name: "Ben",
        untrusted_source: false,
        stages: [{ stage: 0, kind: "permission", id: "memory.manage", status: "pending" }],
        current_stage: 0,
        status: "pending",
        can_decide: true,
        created_at: "2026-12-29T12:00:00Z",
        updated_at: "2026-12-29T12:00:00Z",
      },
    ]);
    const decideSpy = vi.spyOn(memoriesApi, "decideChangeRequest").mockResolvedValue({} as never);
    vi.spyOn(api, "divisions").mockResolvedValue([]);
    vi.spyOn(api, "people").mockResolvedValue([]);

    render(
      <MemoriesView
        me={{ principal_id: "ana", display_name: "Ana" }}
        spaces={[]}
        initialTab="requests"
        navigate={() => {}}
      />,
    );
    await settle();

    const approveBtn = screen.getByRole("button", { name: /Approve/i }) as HTMLButtonElement;
    expect(approveBtn.disabled).toBe(true);
    expect(screen.getByText("directive")).toBeTruthy();

    fireEvent.click(screen.getByRole("checkbox"));
    expect(approveBtn.disabled).toBe(false);

    fireEvent.click(approveBtn);
    await settle();
    expect(decideSpy).toHaveBeenCalledWith("mcr_att_1", {
      allow: true,
      reviewed_sha256: "deadbeef1234567890abcdef",
    });
  });

  it("renders MemoryPreflightDrawer with always-active, searchable, and owner-only exclusions", async () => {
    vi.spyOn(memoriesApi, "eligible").mockResolvedValue({
      space_id: "sp_shared",
      epoch: 1,
      teams_bridged: false,
      autonomous_memory_enabled: true,
      always_active: [
        {
          memory_id: "mem_p1",
          scope: "personal",
          kind: "preference",
          authority: "directive",
          title: "USD millions standard",
          body: "Always express currency values in USD millions.",
          pinned: false,
          untrusted: false,
          has_labels: false,
          predicted_push: true,
        },
      ],
      available_to_recall: [],
      exclusions: [
        { memory_id: "mem_priv", title: "Private note", scope: "personal", reason: "Personal memory not opted into shared rooms" },
      ],
      total_eligible: 1,
    });

    render(
      <MemoryPreflightDrawer
        open
        spaceId="sp_shared"
        draftText="USD revenue"
        onClose={() => {}}
        onManageMemories={() => {}}
      />,
    );
    await settle();

    expect(screen.getByText("What this task can source")).toBeTruthy();
    expect(screen.getByText("USD millions standard")).toBeTruthy();
    expect(screen.getByText(/Excluded memories of yours/i)).toBeTruthy();
  });

  it("renders verbatim directives once without duplicating identical title and body, using solid surface tokens", async () => {
    vi.spyOn(memoriesApi, "eligible").mockResolvedValue({
      space_id: "sp_personal",
      epoch: 1,
      teams_bridged: false,
      autonomous_memory_enabled: true,
      always_active: [
        {
          memory_id: "mem_dup",
          scope: "session",
          kind: "correction",
          authority: "directive",
          title: "report every figure in GBP millions",
          body: "report every figure in GBP millions",
          pinned: false,
          untrusted: false,
          has_labels: false,
          predicted_push: true,
        },
      ],
      available_to_recall: [],
      exclusions: [],
      total_eligible: 1,
    });

    render(
      <MemoryPreflightDrawer
        spaceId="sp_personal"
        onClose={() => {}}
        onManageMemories={() => {}}
      />,
    );
    await settle();

    // Must appear exactly ONCE (not duplicated bold title + muted body!)
    expect(screen.getAllByText("report every figure in GBP millions")).toHaveLength(1);
    const dialog = screen.getByRole("dialog", { name: /What memories this task can source/i });
    expect(dialog.innerHTML).not.toContain("var(--surface)");
  });

  it("hides Save to Personal and shows untrusted badge for untrusted session memories (M2), exposes aria-pressed (L2), and preserves >90-char derived bodies (M3)", async () => {
    const longBody =
      "Always present senior secured leverage, total net leverage, and minimum liquidity covenant headroom in GBP millions across every summary table.";
    const truncatedTitle = longBody.slice(0, 90);
    const untrustedSession: GovernedMemory = {
      ...samplePersonal,
      memory_id: "mem_sess_untrusted",
      scope: "session",
      effective_scope: "session",
      authority: "data",
      untrusted: true,
      title: truncatedTitle,
      body: longBody,
    };
    const untrustedDetail: MemoryDetail = {
      ...sampleDetail,
      ...untrustedSession,
    };

    vi.spyOn(memoriesApi, "list").mockImplementation(async (params) => ({
      memories: params?.status === "candidate" ? [] : [untrustedSession],
      autonomous_memory_enabled: true,
    }));
    vi.spyOn(memoriesApi, "listShares").mockResolvedValue({ incoming: [], outgoing: [] });
    vi.spyOn(memoriesApi, "listChangeRequests").mockResolvedValue([]);
    vi.spyOn(memoriesApi, "get").mockResolvedValue(untrustedDetail);
    vi.spyOn(api, "divisions").mockResolvedValue([]);
    vi.spyOn(api, "people").mockResolvedValue([]);

    render(
      <MemoriesView
        me={{ principal_id: "ana", display_name: "Ana" }}
        spaces={[{ space_id: "sp_1", kind: "personal", name: "Personal", current_epoch: 1, member: true }]}
        navigate={() => {}}
      />,
    );
    await settle();

    // L2: scope filter exposes aria-pressed
    const allBtn = screen.getByRole("button", { name: /All \(1\)/i });
    expect(allBtn.getAttribute("aria-pressed")).toBe("true");

    // M3: full >90-char body is shown without truncating to 90 chars or duplicating
    expect(screen.getAllByText(longBody)).toHaveLength(1);

    // Open detail inspector -> M2: Untrusted badge present & Save to Personal hidden!
    fireEvent.click(screen.getByText(longBody));
    await settle();
    expect(screen.getAllByText("Untrusted data").length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByRole("button", { name: /Save to Personal/i })).toBeNull();
  });
});
