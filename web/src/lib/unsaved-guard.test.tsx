import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { forwardRef, useImperativeHandle, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "@/App";
import { ArtifactDrawer } from "@/components/viewers/ArtifactDrawer";
import { EvidenceProvider, useOpenEvidence } from "@/components/viewers/EvidenceViewer";
import * as apiMod from "@/lib/api";
import { api, clearClientCaches, signInAs, type ArtifactDetail } from "@/lib/api";
import * as notificationsMod from "@/lib/notifications";
import { reviewApi } from "@/lib/review";

// Mock OfficeViewer so tests can simulate unsaved Office edits without WASM
let mockOfficeDirty = false;
let mockOfficeMountCount = 0;

vi.mock("@/components/viewers/OfficeViewer", () => ({
  OfficeViewer: forwardRef(function MockOfficeViewer(
    props: { onRequestComment?: (a: any) => void },
    ref: any,
  ) {
    const [note, setNote] = useState("initial");
    useState(() => {
      mockOfficeMountCount += 1;
      return true;
    });
    useImperativeHandle(ref, () => ({
      hasUnsavedChanges: () => mockOfficeDirty,
    }));
    return (
      <div data-testid="mock-office-viewer">
        <span data-testid="office-local-state">{note}</span>
        <button
          type="button"
          data-testid="office-make-dirty"
          onClick={() => {
            mockOfficeDirty = true;
            setNote("edited-in-office");
          }}
        >
          Edit cell
        </button>
        <button
          type="button"
          data-testid="office-comment-c14"
          onClick={() => props.onRequestComment?.({ kind: "cell", sheet: "Model", range: "C14" })}
        >
          Comment on C14
        </button>
      </div>
    );
  }),
}));

const XLSX_DETAIL: ArtifactDetail = {
  artifact: {
    artifact_id: "art_xlsx",
    space_id: "sp_1",
    name: "model.xlsx",
    title: "Credit Model",
    kind: "xlsx",
    render_mode: "xlsx",
    version: 1,
    uploaded_by: "alice",
  },
  versions: [{ artifact_id: "art_xlsx", version: 1, created_at: "2026-01-10T10:00:00Z" }],
  chunks: [{ chunk_id: "chk_1", ord: 0, text: "Revenue 100", heading: "Model" }],
  comments: [],
};

const MD_DETAIL: ArtifactDetail = {
  artifact: {
    artifact_id: "art_md",
    space_id: "sp_1",
    name: "memo.md",
    title: "Credit Memo",
    kind: "markdown",
    render_mode: "markdown",
    version: 1,
    inline_content: "Initial memo text",
    uploaded_by: "alice",
  },
  versions: [{ artifact_id: "art_md", version: 1, created_at: "2026-01-10T10:00:00Z" }],
  chunks: [{ chunk_id: "chk_1", ord: 0, text: "Initial memo text", heading: "Section 1" }],
  comments: [],
};

const asking = () => screen.queryByRole("alertdialog");

/** Answers the app's own question, then waits for it to go away. */
async function answer(button: "Keep editing" | "Discard") {
  fireEvent.click(await screen.findByRole("button", { name: button }));
  await waitFor(() => expect(asking()).toBeNull());
}

describe("Unsaved document changes guard (A56)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    clearClientCaches();
    mockOfficeDirty = false;
    mockOfficeMountCount = 0;
    window.history.replaceState(null, "", "/");
  });

  afterEach(() => {
    window.history.replaceState(null, "", "/");
    signInAs(null);
  });

  it("keeps OfficeViewer alive behind Comments tab on 'Comment on C14' without asking, and asks before switching to Extracted text", async () => {
    vi.spyOn(api, "artifactDetail").mockResolvedValue(XLSX_DETAIL);
    vi.spyOn(reviewApi, "listReviews").mockResolvedValue([]);
    vi.spyOn(reviewApi, "blocks").mockResolvedValue({ blocks: [], partial: false });
    render(
      <ArtifactDrawer
        spaceId="sp_1"
        me="alice"
        artifactId="art_xlsx"
        people={[{ principal_id: "alice", display_name: "Alice" }]}
        onClose={vi.fn()}
        onSelectArtifact={vi.fn()}
      />,
    );

    await screen.findByTestId("mock-office-viewer");
    fireEvent.click(screen.getByTestId("office-make-dirty"));
    expect(screen.getByTestId("office-local-state").textContent).toBe("edited-in-office");
    expect(mockOfficeMountCount).toBe(1);

    // Click "Comment on C14" -> switches to Comments tab WITHOUT prompting and keeps editor alive
    fireEvent.click(screen.getByTestId("office-comment-c14"));
    await screen.findByTestId("review-comments-panel");
    expect(asking()).toBeNull();

    // Switch back to Preview -> same OfficeViewer instance is still mounted with local edits intact
    fireEvent.click(screen.getByRole("button", { name: /^Preview$/i }));
    expect(mockOfficeMountCount).toBe(1);
    expect(screen.getByTestId("office-local-state").textContent).toBe("edited-in-office");

    // Switching to Extracted text WOULD unmount OfficeViewer -> MUST ask and stay if declined
    fireEvent.click(screen.getByRole("button", { name: /Extracted text/i }));
    await answer("Keep editing");
    expect(screen.getByTestId("office-local-state").textContent).toBe("edited-in-office");
  });

  it("keeps DirectEditor alive when switching to Comments tab without asking, and guards switching to Preview", async () => {
    vi.spyOn(api, "artifactDetail").mockResolvedValue(MD_DETAIL);
    vi.spyOn(reviewApi, "listReviews").mockResolvedValue([]);
    render(
      <ArtifactDrawer
        spaceId="sp_1"
        me="alice"
        artifactId="art_md"
        people={[{ principal_id: "alice", display_name: "Alice" }]}
        onClose={vi.fn()}
        onSelectArtifact={vi.fn()}
      />,
    );

    const editTab = await screen.findByTestId("artifact-edit-tab");
    fireEvent.click(editTab);
    const editorArea = await screen.findByLabelText(/Document source editor/i);
    fireEvent.change(editorArea, { target: { value: "Updated memo draft" } });

    // Switch to Comments -> NO prompt, editor stays alive in background
    fireEvent.click(screen.getByTestId("artifact-comments-tab"));
    await screen.findByTestId("review-comments-panel");
    expect(asking()).toBeNull();

    // Switch back to Edit -> draft text is still there!
    fireEvent.click(screen.getByTestId("artifact-edit-tab"));
    expect((screen.getByLabelText(/Document source editor/i) as HTMLTextAreaElement).value).toBe(
      "Updated memo draft",
    );

    // Switch to Preview tab (first Preview button in drawer toolbar) while dirty -> asks and stays if user cancels
    fireEvent.click(screen.getAllByRole("button", { name: /^Preview$/i })[0]!);
    await answer("Keep editing");
    expect((screen.getByLabelText(/Document source editor/i) as HTMLTextAreaElement).value).toBe(
      "Updated memo draft",
    );

    // beforeunload fires when dirty (even while switched to Comments tab in background)
    fireEvent.click(screen.getByTestId("artifact-comments-tab"));
    const unloadEv = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unloadEv);
    expect(unloadEv.defaultPrevented).toBe(true);
  });

  it("guards EvidenceProvider against Back, route changes, and opening Cmd+K when edits are unsaved", async () => {
    vi.spyOn(api, "artifactDetail").mockResolvedValue(MD_DETAIL);
    vi.spyOn(reviewApi, "listReviews").mockResolvedValue([]);
    function Trigger() {
      const open = useOpenEvidence();
      return (
        <button
          type="button"
          onClick={() =>
            open(
              { server: "room_files", object_ref: "art_md", artifact_id: "art_md" },
              { spaceId: "sp_1" },
            )
          }
        >
          Open source
        </button>
      );
    }

    render(
      <EvidenceProvider me="alice" routeKey="/grids/g1">
        <Trigger />
      </EvidenceProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: /Open source/i }));
    const editTab = await screen.findByTestId("artifact-edit-tab");
    fireEvent.click(editTab);
    const editorArea = await screen.findByLabelText(/Document source editor/i);
    fireEvent.change(editorArea, { target: { value: "Unsaved evidence edit" } });

    // Dispatching popstate must NOT silently close EvidenceProvider
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(screen.getByTestId("evidence-panel")).toBeTruthy();
    expect((screen.getByLabelText(/Document source editor/i) as HTMLTextAreaElement).value).toBe(
      "Unsaved evidence edit",
    );
    // Closing it for real asks first
    expect(asking()).toBeNull();
    fireEvent.keyDown(window, { key: "Escape" });
    await answer("Keep editing");
    expect(screen.getByTestId("evidence-panel")).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    await answer("Discard");
    expect(screen.queryByTestId("evidence-panel")).toBeNull();
  });

  it("guards Back button in App and keeps the address bar at the current document when user stays", async () => {
    signInAs("alice");
    window.history.replaceState(null, "", "/spaces/sp_1");

    vi.spyOn(api, "authConfig").mockResolvedValue({ mode: "dev" } as any);
    vi.spyOn(api, "me").mockResolvedValue({
      principal_id: "alice",
      display_name: "Alice",
      roles: [],
    } as any);
    vi.spyOn(api, "spaces").mockResolvedValue([
      { space_id: "sp_1", name: "Deal Room", kind: "private", member: true } as any,
    ]);
    vi.spyOn(api, "space").mockResolvedValue({
      space: { space_id: "sp_1", name: "Deal Room", kind: "private", member: true },
      messages: [],
      people: [{ principal_id: "alice", display_name: "Alice" }],
      artifacts: [MD_DETAIL.artifact],
      memories: [],
      tasks: [],
      approvals: [],
      playbooks: [],
    } as any);
    vi.spyOn(api, "artifacts").mockResolvedValue([MD_DETAIL.artifact]);
    vi.spyOn(api, "artifactDetail").mockResolvedValue(MD_DETAIL);
    vi.spyOn(api, "models").mockResolvedValue({ models: [], default_model: "" } as any);
    vi.spyOn(api, "approvals").mockResolvedValue([]);
    vi.spyOn(api, "inbox").mockResolvedValue({ approvals: [], alerts: [], finished: [], mentions: [] });
    vi.spyOn(api, "skills").mockResolvedValue([] as any);
    vi.spyOn(apiMod, "live").mockReturnValue({ close: vi.fn(), reconnect: vi.fn() } as any);
    vi.spyOn(reviewApi, "listReviews").mockResolvedValue([]);
    vi.spyOn(notificationsMod, "liveMe").mockReturnValue({ close: vi.fn(), reconnect: vi.fn() });
    vi.spyOn(notificationsMod.notificationsApi, "unread").mockResolvedValue({
      rooms: [],
      notifications: 0,
      cap: 100,
    });
    vi.spyOn(notificationsMod.notificationsApi, "list").mockResolvedValue({ items: [], next: null });

    const swListeners: ((ev: any) => void)[] = [];
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: {
        addEventListener: (_type: string, fn: (ev: any) => void) => swListeners.push(fn),
        removeEventListener: (_type: string, fn: (ev: any) => void) => {
          const i = swListeners.indexOf(fn);
          if (i >= 0) swListeners.splice(i, 1);
        },
      },
    });

    // Start at /inbox then navigate to /spaces/sp_1/artifacts/art_md via history
    window.history.replaceState(null, "", "/inbox");
    window.history.pushState(null, "", "/spaces/sp_1/artifacts/art_md");

    render(<App />);

    const editTab = await screen.findByTestId("artifact-edit-tab");
    fireEvent.click(editTab);
    const editorArea = await screen.findByLabelText(/Document source editor/i);
    fireEvent.change(editorArea, { target: { value: "Dirty doc edit" } });

    // 1. Push notification message from service worker -> asks before navigating, stays if declined
    act(() => {
      for (const fn of swListeners) {
        fn({ data: { type: "conclave:navigate", link: "/spaces/sp_1/artifacts/art_other" } });
      }
    });
    await answer("Keep editing");
    expect(window.location.pathname).toBe("/spaces/sp_1/artifacts/art_md");
    expect((screen.getByLabelText(/Document source editor/i) as HTMLTextAreaElement).value).toBe(
      "Dirty doc edit",
    );

    // 2. Pressing Back -> asks before navigating, restores address bar when user stays
    await act(async () => {
      window.history.back();
      await new Promise((r) => setTimeout(r, 60));
    });
    await answer("Keep editing");
    expect(window.location.pathname).toBe("/spaces/sp_1/artifacts/art_md");
    expect((screen.getByLabelText(/Document source editor/i) as HTMLTextAreaElement).value).toBe(
      "Dirty doc edit",
    );

    // 3. Same-space notification / route change (e.g. clicking Inbox in sidebar) -> asks, stays if declined
    fireEvent.click(screen.getByRole("button", { name: /^Inbox$/i }));
    await answer("Keep editing");
    expect(window.location.pathname).toBe("/spaces/sp_1/artifacts/art_md");

    // 4. Opening Cmd+K does not discard or close edits; picking a result goes through the guard
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    await screen.findByTestId("conclave-command-palette");
    expect(asking()).toBeNull();
    expect((screen.getByLabelText(/Document source editor/i) as HTMLTextAreaElement).value).toBe(
      "Dirty doc edit",
    );
    fireEvent.keyDown(window, { key: "Escape" });

    // 5. Same file at another page via SW/notification link asks before reloading
    act(() => {
      for (const fn of swListeners) {
        fn({ data: { type: "conclave:navigate", link: "/spaces/sp_1/artifacts/art_md?page=3" } });
      }
    });
    await answer("Keep editing");
    expect(window.location.pathname).toBe("/spaces/sp_1/artifacts/art_md");
    expect(window.location.search).toBe("");

    // 6. Confirming discard lets Back succeed, then navigate forward to test Forward guard too
    await act(async () => {
      window.history.back();
      await new Promise((r) => setTimeout(r, 60));
    });
    expect(window.location.pathname).toBe("/spaces/sp_1/artifacts/art_md"); // stays put while asking
    await answer("Discard");
    await waitFor(() => expect(window.location.pathname).toBe("/inbox"));

    // Navigate from /inbox -> /spaces/sp_1/artifacts/art_md -> /skills -> Back to art_md, then edit & try Forward
    act(() => {
      for (const fn of swListeners) {
        fn({ data: { type: "conclave:navigate", link: "/spaces/sp_1/artifacts/art_md" } });
      }
    });
    await screen.findByTestId("artifact-edit-tab");
    act(() => {
      for (const fn of swListeners) {
        fn({ data: { type: "conclave:navigate", link: "/skills" } });
      }
    });
    await waitFor(() => expect(window.location.pathname).toBe("/skills"));
    await act(async () => {
      window.history.back();
      await new Promise((r) => setTimeout(r, 60));
    });
    await waitFor(() => expect(window.location.pathname).toBe("/spaces/sp_1/artifacts/art_md"));
    fireEvent.click(await screen.findByTestId("artifact-edit-tab"));
    fireEvent.change(await screen.findByLabelText(/Document source editor/i), {
      target: { value: "Dirty before Forward" },
    });

    await act(async () => {
      window.history.forward();
      await new Promise((r) => setTimeout(r, 80));
    });
    await answer("Keep editing");
    expect(window.location.pathname).toBe("/spaces/sp_1/artifacts/art_md");
    expect((screen.getByLabelText(/Document source editor/i) as HTMLTextAreaElement).value).toBe(
      "Dirty before Forward",
    );
  });

  it("service worker notificationclick posts a message to an open tab instead of calling navigate", async () => {
    const swPath = path.resolve(__dirname, "../../public/sw.js");
    const code = fs.readFileSync(swPath, "utf8");
    const listeners: Record<string, (ev: any) => void> = {};
    const postMessage = vi.fn();
    const navigate = vi.fn();
    const focus = vi.fn().mockImplementation(async function (this: any) {
      return this;
    });
    const fakeClient = {
      url: "https://conclave.example/spaces/sp_1",
      focused: true,
      visibilityState: "visible",
      focus,
      navigate,
      postMessage,
    };

    const selfObj = {
      location: { origin: "https://conclave.example" },
      addEventListener: (type: string, fn: (ev: any) => void) => {
        listeners[type] = fn;
      },
      clients: {
        claim: vi.fn().mockResolvedValue(undefined),
        matchAll: vi.fn().mockResolvedValue([fakeClient]),
        openWindow: vi.fn(),
      },
      registration: {
        showNotification: vi.fn(),
      },
    };

    vm.runInNewContext(code, { self: selfObj, URL });

    let pending: Promise<unknown> | undefined;
    listeners["notificationclick"]?.({
      notification: {
        close: vi.fn(),
        data: { link: "/spaces/sp_1/artifacts/art_2" },
      },
      waitUntil: (p: Promise<unknown>) => {
        pending = p;
      },
    });
    await pending;

    expect(focus).toHaveBeenCalledTimes(1);
    expect(navigate).not.toHaveBeenCalled();
    expect(postMessage).toHaveBeenCalledWith({
      type: "conclave:navigate",
      link: "/spaces/sp_1/artifacts/art_2",
    });
  });
});
