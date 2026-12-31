import { act, render } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { summarizeSelectedElements, type SelectedDiagramElement } from "@/lib/diagrams/selected-elements";
import { type DiagramLiveHandle, type DiagramLiveMessage } from "@/lib/diagrams/live-diagram";
import { type DiagramDocument, type ExcalidrawElementLike } from "@/lib/diagrams/diagram-types";

let mockScene: ExcalidrawElementLike[] = [];
let mockAppState: Record<string, unknown> = {
  viewBackgroundColor: "#ffffff",
  gridSize: null,
  selectedElementIds: {},
};
let mockOnChange: ((els: readonly unknown[], appState?: Record<string, unknown>) => void) | null = null;
const mockExportToBlob = vi.fn(
  async (opts: { mimeType?: string; appState?: Record<string, unknown> }) =>
    new Blob(["img"], { type: opts.mimeType || "image/png" }),
);
let mockScrollToContent = vi.fn();
let mockLiveOnEvent: ((msg: DiagramLiveMessage) => void) | null = null;
let mockLiveConnectCount = 0;
let mockSentBatches: Array<{ elements: ExcalidrawElementLike[]; batchId?: string }> = [];
let mockLiveCloseCount = 0;
let mockSyncVersionCalls: string[] = [];
let mockSendShouldSucceed = true;
let mockHoldCanvas = false;
let mockHandOverApi: (() => void) | null = null;
let mockLoadDrawing: (() => void) | null = null;
const mockToastError = vi.fn();

vi.mock("sonner", () => ({
  toast: {
    error: (...args: unknown[]) => mockToastError(...args),
    info: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
  },
}));

vi.mock("@/lib/interface/theme", () => ({
  useTheme: () => ({ isDark: false }),
}));

vi.mock("@/lib/diagrams/live-diagram", async () => {
  const actual = await vi.importActual<typeof import("@/lib/diagrams/live-diagram")>(
    "@/lib/diagrams/live-diagram",
  );
  return {
    ...actual,
    liveDiagram: (_diagramId: string, onEvent: (msg: DiagramLiveMessage) => void): DiagramLiveHandle => {
      mockLiveConnectCount += 1;
      mockLiveOnEvent = onEvent;
      return {
        sendElements: (elements, batchId) => {
          if (!mockSendShouldSucceed) return false;
          mockSentBatches.push({ elements: elements.map((e) => ({ ...e })), batchId });
          return true;
        },
        sendCursor: vi.fn(),
        syncVersion: (id) => mockSyncVersionCalls.push(id),
        close: () => {
          mockLiveCloseCount += 1;
        },
      };
    },
  };
});

vi.mock("@excalidraw/excalidraw", () => {
  const React = require("react");
  return {
    CaptureUpdateAction: { NEVER: "NEVER" },
    reconcileElements: (local: ExcalidrawElementLike[], remote: ExcalidrawElementLike[]) => {
      const out = local.map((e) => ({ ...e }));
      const idx = new Map(out.map((e, i) => [e.id, i]));
      for (const r of remote) {
        const pos = idx.get(r.id);
        if (pos === undefined) {
          idx.set(r.id, out.length);
          out.push({ ...r });
        } else {
          const cur = out[pos]!;
          const cv = Number(cur.version ?? 1);
          const rv = Number(r.version ?? 1);
          const cn = Number(cur.versionNonce ?? 0);
          const rn = Number(r.versionNonce ?? 0);
          if (rv > cv || (rv === cv && rn < cn)) out[pos] = { ...r };
        }
      }
      return out;
    },
    exportToSvg: vi.fn(),
    exportToBlob: (opts: { mimeType?: string }) => mockExportToBlob(opts),
    MainMenu: Object.assign(
      ({ children }: { children?: React.ReactNode }) => React.createElement("div", null, children),
      {
        DefaultItems: {
          ClearCanvas: () => null,
          Export: () => null,
          SaveAsImage: () => null,
          ChangeCanvasBackground: () => null,
        },
      },
    ),
    WelcomeScreen: Object.assign(
      ({ children }: { children?: React.ReactNode }) => React.createElement("div", null, children),
      {
        Hints: { ToolbarHint: () => null },
        Center: Object.assign(
          ({ children }: { children?: React.ReactNode }) => React.createElement("div", null, children),
          {
            Heading: ({ children }: { children?: React.ReactNode }) =>
              React.createElement("div", null, children),
          },
        ),
      },
    ),
    Excalidraw: ({
      excalidrawAPI,
      initialData,
      onChange,
    }: {
      excalidrawAPI?: (api: unknown) => void;
      initialData?: { elements?: ExcalidrawElementLike[] };
      onChange?: (els: readonly unknown[], appState?: Record<string, unknown>) => void;
    }) => {
      mockOnChange = onChange ?? null;
      const calledRef = React.useRef(false);
      React.useEffect(() => {
        if (calledRef.current) return;
        calledRef.current = true;
        const load = () => {
          mockScene = (initialData?.elements ?? []).map((e, i) => ({
            ...e,
            index: e.index ?? `a${i}`,
          }));
        };
        const handOver = () =>
          excalidrawAPI?.({
            getSceneElementsIncludingDeleted: () => mockScene,
            getSceneElements: () => mockScene.filter((e) => !e.isDeleted),
            getAppState: () => mockAppState,
            getFiles: () => ({}),
            updateScene: ({ elements }: { elements?: ExcalidrawElementLike[] }) => {
              if (elements) mockScene = elements.map((e) => ({ ...e }));
            },
            scrollToContent: mockScrollToContent,
          });
        if (!mockHoldCanvas) {
          load();
          handOver();
          return;
        }
        mockHandOverApi = () => {
          mockAppState = { ...mockAppState, isLoading: true };
          handOver();
        };
        mockLoadDrawing = () => {
          load();
          mockAppState = { ...mockAppState, isLoading: false };
          mockOnChange?.(mockScene, mockAppState);
        };
      }, [excalidrawAPI, initialData]);
      return React.createElement("div", { "data-testid": "mock-excalidraw" });
    },
  };
});

import { DiagramCanvas } from "./DiagramCanvas";
import { type DiagramCanvasHandle } from "./diagram-canvas-types";

const el = (
  id: string,
  version = 1,
  versionNonce = 10,
  extra: Record<string, unknown> = {},
): ExcalidrawElementLike => ({
  id,
  type: "rectangle",
  x: 10,
  y: 10,
  width: 100,
  height: 50,
  version,
  versionNonce,
  isDeleted: false,
  ...extra,
});

const docWith = (elements: ExcalidrawElementLike[]): DiagramDocument => ({
  type: "excalidraw",
  version: 2,
  title: "Test Board",
  elements,
});

describe("DiagramCanvas live-sync state machine (H4, M7, M9, M10, M11, N1, N2, N3, N6, N7)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockScene = [];
    mockAppState = { viewBackgroundColor: "#ffffff", gridSize: null, selectedElementIds: {} };
    mockOnChange = null;
    mockScrollToContent = vi.fn();
    mockLiveOnEvent = null;
    mockLiveConnectCount = 0;
    mockSentBatches = [];
    mockLiveCloseCount = 0;
    mockSyncVersionCalls = [];
    mockSendShouldSucceed = true;
    mockHoldCanvas = false;
    mockHandOverApi = null;
    mockLoadDrawing = null;
    mockToastError.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("does NOT broadcast phantom diffs on open (M7) and does NOT open WS when liveEnabled=false (M10)", () => {
    const onDirty = vi.fn();
    render(
      <DiagramCanvas
        diagramId="art_v1"
        seriesId="art_v1"
        initialDocument={docWith([el("a", 1, 5)])}
        liveEnabled={false}
        onDirtyChange={onDirty}
      />,
    );
    expect(mockLiveConnectCount).toBe(0);
    act(() => {
      mockOnChange?.(mockScene);
      vi.advanceTimersByTime(300);
    });
    expect(mockSentBatches).toHaveLength(0);
    expect(onDirty).not.toHaveBeenCalledWith(true);
  });

  it("flushes pending edits on unmount/reconnect and stays connected across version saves (H4, M9)", () => {
    const ref = createRef<DiagramCanvasHandle>();
    const onRemoteVersion = vi.fn();
    const { rerender, unmount } = render(
      <DiagramCanvas
        ref={ref}
        diagramId="art_v1"
        seriesId="ser_1"
        initialDocument={docWith([el("a", 1, 5)])}
        onRemoteVersion={onRemoteVersion}
      />,
    );
    expect(mockLiveConnectCount).toBe(1);
    act(() => {
      mockLiveOnEvent?.({ type: "hello", client_id: "self_c1" });
    });

    act(() => {
      ref.current?.notifySavedVersion("art_v2", [el("a", 1, 5)]);
    });
    rerender(
      <DiagramCanvas
        ref={ref}
        diagramId="art_v2"
        seriesId="ser_1"
        initialDocument={docWith([el("a", 1, 5)])}
        onRemoteVersion={onRemoteVersion}
      />,
    );
    expect(mockLiveConnectCount).toBe(1);
    expect(mockSyncVersionCalls).toEqual(["art_v2"]);

    act(() => {
      mockLiveOnEvent?.({
        type: "diagram_version",
        series_id: "ser_1",
        artifact_id: "art_v2",
        version: 2,
        sender_client_id: "self_c1",
        elements: [el("a", 1, 5)],
      });
    });
    expect(onRemoteVersion).not.toHaveBeenCalled();

    act(() => {
      mockScene = [el("a", 1, 5), el("b_unmount", 1, 9)];
      mockOnChange?.(mockScene);
    });
    expect(mockSentBatches).toHaveLength(0);
    unmount();
    expect(mockSentBatches).toHaveLength(1);
    expect(mockSentBatches[0]?.elements.map((e) => e.id)).toEqual(["b_unmount"]);
    expect(mockLiveCloseCount).toBe(1);
  });

  it("drops agent-removed elements and restore-replaced elements on diagram_version while keeping ONLY genuine unacked local edits (N1, N2, M9)", () => {
    const onRemoteVersion = vi.fn();
    render(
      <DiagramCanvas
        diagramId="art_v1"
        seriesId="ser_2"
        initialDocument={docWith([el("keep", 1, 5), el("agent_will_remove", 1, 6)])}
        onRemoteVersion={onRemoteVersion}
      />,
    );
    act(() => {
      vi.advanceTimersByTime(100);
    });
    mockScrollToContent.mockClear();

    act(() => {
      mockScene = [el("keep", 1, 5), el("agent_will_remove", 1, 6), el("local_unacked", 1, 7)];
    });

    act(() => {
      mockLiveOnEvent?.({
        type: "diagram_version",
        series_id: "ser_2",
        artifact_id: "art_v2",
        version: 2,
        sender_client_id: "agent_bot",
        elements: [el("keep", 1, 5), el("agent_added", 1, 8)],
      });
    });

    const ids = mockScene.map((e) => e.id);
    expect(ids).toContain("keep");
    expect(ids).toContain("agent_added");
    expect(ids).toContain("local_unacked");
    expect(ids).not.toContain("agent_will_remove");
    expect(mockScrollToContent).not.toHaveBeenCalled();
    expect(mockSentBatches.at(-1)?.elements.map((e) => e.id)).toEqual(["local_unacked"]);

    mockSentBatches = [];
    act(() => {
      mockLiveOnEvent?.({
        type: "diagram_version",
        series_id: "ser_2",
        artifact_id: "art_v3",
        version: 3,
        replace: true,
        sender_client_id: "other_user",
        elements: [el("keep", 1, 5)],
      });
    });
    expect(mockScene.map((e) => e.id)).toEqual(["keep"]);
    expect(mockSentBatches).toHaveLength(0);
  });

  it("converges clamped versions on ack sync_elements (N3), skips post-save tombstones (N6), resends unacked on snapshot (M11), and avoids DLP toast storms (N7)", () => {
    const ref = createRef<DiagramCanvasHandle>();
    const onDirty = vi.fn();
    render(
      <DiagramCanvas
        ref={ref}
        diagramId="art_v1"
        seriesId="ser_3"
        initialDocument={docWith([el("a", 1, 5)])}
        onDirtyChange={onDirty}
      />,
    );

    act(() => {
      ref.current?.notifySavedVersion("art_v2", [el("a", 1, 5)]);
      mockScene = [el("a", 1, 5), el("old_deleted", 2, 3, { isDeleted: true })];
      mockOnChange?.(mockScene);
      vi.advanceTimersByTime(300);
    });
    expect(mockSentBatches).toHaveLength(0);

    act(() => {
      mockScene = [el("a", 1, 5), el("clamped_el", 999999, 1)];
      mockOnChange?.(mockScene);
      vi.advanceTimersByTime(200);
    });
    expect(mockSentBatches).toHaveLength(1);
    const b1 = mockSentBatches[0]!.batchId!;
    act(() => {
      mockLiveOnEvent?.({
        type: "ack",
        batch_id: b1,
        seq: 2,
        sync_elements: [el("clamped_el", 10000, 1)],
      });
    });
    expect(mockScene.find((e) => e.id === "clamped_el")?.version).toBe(10000);

    mockSentBatches = [];
    act(() => {
      mockScene = [el("a", 1, 5), el("clamped_el", 10000, 1), el("dlp_el", 1, 2, { text: "AKIA..." })];
      mockOnChange?.(mockScene);
      vi.advanceTimersByTime(200);
    });
    const bDlp = mockSentBatches[0]!.batchId!;
    act(() => {
      mockLiveOnEvent?.({ type: "nack", batch_id: bDlp, retryable: false, detail: "Blocked by DLP" });
    });
    expect(mockToastError).toHaveBeenCalledTimes(1);

    mockSentBatches = [];
    act(() => {
      mockScene = [el("a", 2, 6), el("clamped_el", 10000, 1), el("dlp_el", 1, 2, { text: "AKIA..." })];
      mockOnChange?.(mockScene);
      vi.advanceTimersByTime(200);
    });
    expect(mockSentBatches).toHaveLength(1);
    expect(mockSentBatches[0]?.elements.map((e) => e.id)).toEqual(["a"]);

    mockSentBatches = [];
    mockSendShouldSucceed = false;
    act(() => {
      mockScene = [el("a", 2, 6), el("offline_box", 1, 7)];
      mockOnChange?.(mockScene);
      vi.advanceTimersByTime(200);
    });
    expect(mockSentBatches).toHaveLength(0);

    mockSendShouldSucceed = true;
    act(() => {
      mockLiveOnEvent?.({
        type: "diagram_snapshot",
        series_id: "ser_3",
        artifact_id: "art_v2",
        version: 2,
        seq: 3,
        live: true,
        dirty: false,
        elements: [el("a", 2, 6)],
        collaborators: [],
      });
    });
    expect(mockSentBatches).toHaveLength(1);
    expect(mockSentBatches[0]?.elements.map((e) => e.id)).toEqual(["offline_box"]);
  });

  it("preserves unacked local deletes and higher-seq post-version elements across out-of-order diagram_version", () => {
    render(
      <DiagramCanvas
        diagramId="art_v1"
        seriesId="ser_4"
        initialDocument={docWith([el("keep", 1, 5), el("del_me", 1, 6)])}
      />,
    );

    act(() => {
      mockLiveOnEvent?.({
        type: "diagram_elements",
        series_id: "ser_4",
        seq: 6,
        elements: [el("post_ver_el", 1, 9)],
      });
      mockScene = [el("keep", 1, 5), el("del_me", 2, 7, { isDeleted: true }), el("post_ver_el", 1, 9)];
    });

    mockSentBatches = [];
    act(() => {
      mockLiveOnEvent?.({
        type: "diagram_version",
        series_id: "ser_4",
        seq: 5,
        artifact_id: "art_v2",
        version: 2,
        sender_client_id: "peer_1",
        elements: [el("keep", 1, 5), el("del_me", 1, 6)],
      });
    });

    expect(mockScene.find((e) => e.id === "del_me")?.isDeleted).toBe(true);
    expect(mockScene.find((e) => e.id === "post_ver_el")?.isDeleted).toBe(false);
    expect(mockSentBatches.at(-1)?.elements.map((e) => e.id)).toEqual(["del_me"]);
  });

  it("reports native selected elements without marking dirty and exports JPEG/PNG via Excalidraw exportToBlob", async () => {
    const ref = createRef<DiagramCanvasHandle>();
    const dirtySpy = vi.fn();
    const selSpy = vi.fn<(selected: SelectedDiagramElement[]) => void>();
    const rectEl = el("box_1", 1, 10, {
      type: "rectangle",
      boundElements: [{ id: "txt_1", type: "text" }],
    });
    const textEl = el("txt_1", 1, 11, {
      type: "text",
      containerId: "box_1",
      text: "FERC Transmission\nROE 10.35%",
    });
    const arrowEl = el("arr_1", 1, 12, {
      type: "arrow",
      boundElements: [{ id: "arr_lbl", type: "text" }],
    });
    const arrowLbl = el("arr_lbl", 1, 13, {
      type: "text",
      containerId: "arr_1",
      text: "funds",
    });

    const { unmount } = render(
      <DiagramCanvas
        ref={ref}
        diagramId="art_v1"
        seriesId="ser_5"
        initialDocument={docWith([rectEl, textEl, arrowEl, arrowLbl])}
        onDirtyChange={dirtySpy}
        onSelectionChange={selSpy}
      />,
    );

    dirtySpy.mockClear();
    mockSentBatches = [];

    act(() => {
      mockOnChange?.(mockScene, { selectedElementIds: { box_1: true, txt_1: true, arr_1: true } });
      vi.advanceTimersByTime(200);
    });

    expect(dirtySpy).not.toHaveBeenCalled();
    expect(mockSentBatches).toHaveLength(0);
    expect(selSpy).toHaveBeenCalledTimes(1);
    const selected = selSpy.mock.calls[0]![0];
    expect(selected).toEqual([
      { id: "box_1", type: "rectangle", label: "FERC Transmission ROE 10.35%" },
      { id: "arr_1", type: "arrow", label: "funds" },
    ]);

    expect(summarizeSelectedElements(mockScene, {})).toEqual([]);

    mockExportToBlob.mockClear();
    mockAppState = { viewBackgroundColor: "transparent", gridSize: null, selectedElementIds: {} };
    const png = await ref.current!.exportPngBlob();
    const jpg = await ref.current!.exportJpegBlob();
    expect(png.type).toBe("image/png");
    expect(jpg.type).toBe("image/jpeg");
    expect(mockExportToBlob).toHaveBeenCalledWith(
      expect.objectContaining({
        mimeType: "image/jpeg",
        quality: 0.92,
        appState: expect.objectContaining({ viewBackgroundColor: "#ffffff", exportBackground: true }),
      }),
    );

    selSpy.mockClear();
    unmount();
    expect(selSpy).toHaveBeenCalledWith([]);
  });

  describe("live messages that arrive before the canvas has loaded the drawing", () => {
    const snapshot = (seq: number, elements: ExcalidrawElementLike[], dirty = true): DiagramLiveMessage => ({
      type: "diagram_snapshot",
      series_id: "ser_6",
      artifact_id: "art_v1",
      version: 1,
      seq,
      live: true,
      dirty,
      elements,
      collaborators: [],
    });
    const open = (seriesId = "ser_6") => {
      const ref = createRef<DiagramCanvasHandle>();
      const canvas = (id: string) => (
        <DiagramCanvas
          ref={ref}
          diagramId="art_v1"
          seriesId={id}
          initialDocument={docWith([el("a", 1, 5), el("gone", 1, 6)])}
        />
      );
      const view = render(canvas(seriesId));
      return { ref, reopen: (id: string) => view.rerender(canvas(id)) };
    };
    const say = (msg: DiagramLiveMessage) => act(() => mockLiveOnEvent?.(msg));
    const handOverApi = () => act(() => mockHandOverApi!());
    const loadDrawing = () =>
      act(() => {
        mockLoadDrawing!();
        vi.advanceTimersByTime(300);
      });
    const shown = (ref: { current: DiagramCanvasHandle | null }) =>
      Object.fromEntries(
        ref
          .current!.getElements()
          .filter((e) => !e.isDeleted)
          .map((e) => [e.id, e.version]),
      );

    beforeEach(() => {
      mockHoldCanvas = true;
    });

    it("applies them in the order they came, so a save carries everyone's unsaved edits", () => {
      const { ref } = open();
      say(snapshot(4, [el("a", 2, 7), el("theirs", 1, 8)]));
      say({ type: "diagram_elements", series_id: "ser_6", seq: 5, elements: [el("theirs", 2, 9)] });
      handOverApi();
      say({
        type: "diagram_elements",
        series_id: "ser_6",
        seq: 6,
        elements: [el("theirs", 3, 9), el("more", 1, 1)],
      });
      loadDrawing();
      expect(shown(ref)).toEqual({ a: 2, theirs: 3, more: 1 });
      expect(ref.current!.isDirty()).toBe(true);
      expect(mockSentBatches).toHaveLength(0);
    });

    it("applies a snapshot that comes between the canvas opening and its drawing loading", () => {
      const { ref } = open();
      handOverApi();
      say(snapshot(4, [el("a", 1, 5), el("theirs", 1, 8)]));
      loadDrawing();
      expect(shown(ref)).toEqual({ a: 1, theirs: 1 });
      expect(mockSentBatches).toHaveLength(0);
    });

    it("does not send the saved drawing back when it loads", () => {
      const { ref } = open();
      handOverApi();
      loadDrawing();
      expect(mockSentBatches).toHaveLength(0);
      expect(ref.current!.isDirty()).toBe(false);
    });

    it("drops what waited for a diagram the reader has left", () => {
      const { ref, reopen } = open();
      say(snapshot(4, [el("theirs", 1, 8)]));
      reopen("ser_7");
      handOverApi();
      loadDrawing();
      expect(shown(ref)).toEqual({ a: 1, gone: 1 });
    });
  });
});
