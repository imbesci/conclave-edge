import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ApiError, type Artifact } from "@/lib/api";
import { mergeExcalidrawElements } from "@/lib/diagrams/merge-elements";
import { isDiagramArtifact, parseDiagramVersionConflict } from "@/lib/diagrams/diagrams-api";
import { routePath } from "@/lib/navigation/route-path";
import { parseRoute } from "@/lib/navigation/parse-route";
import { DiagramChatCard } from "./DiagramCard";
import { EmbeddedDiagramPanel } from "./EmbeddedDiagramPanel";

describe("collaborative diagrams frontend helpers, card & safety invariants", () => {
  it("parses and serializes /diagrams and /diagrams/:id routes", () => {
    expect(parseRoute("/diagrams")).toEqual({ view: "diagrams" });
    expect(parseRoute("/diagrams/art_dg_123")).toEqual({ view: "diagram", diagramId: "art_dg_123" });
    expect(routePath({ view: "diagrams" })).toBe("/diagrams");
    expect(routePath({ view: "diagram", diagramId: "art_dg_123" })).toBe("/diagrams/art_dg_123");
  });

  it("reconciles concurrent element edits matching Excalidraw 0.18.1 (lower versionNonce wins ties — M8, L6)", () => {
    const base = [
      { id: "a", type: "rectangle", x: 10, y: 10, width: 100, height: 50, version: 2, versionNonce: 10 },
      { id: "b", type: "ellipse", x: 200, y: 10, width: 100, height: 50, version: 1, versionNonce: 5 },
      { id: "d", type: "rectangle", x: 300, y: 10, width: 100, height: 50, version: 1, versionNonce: 5 },
    ];
    const incoming = [
      { id: "a", type: "rectangle", x: 99, y: 10, width: 100, height: 50, version: 3, versionNonce: 1 },
      { id: "b", type: "ellipse", x: 55, y: 0, width: 100, height: 50, version: 1, versionNonce: 2 },
      { id: "d", type: "rectangle", x: 88, y: 0, width: 100, height: 50, version: 1, versionNonce: 9 },
      { id: "c", type: "diamond", x: 350, y: 40, width: 120, height: 80, version: 1, versionNonce: 9 },
    ];
    const merged = mergeExcalidrawElements(base, incoming);
    const byId = new Map(merged.map((e) => [e.id, e]));
    expect(byId.get("a")?.x).toBe(99);
    expect(byId.get("b")?.x).toBe(55);
    expect(byId.get("d")?.x).toBe(300);
    expect(byId.get("c")?.type).toBe("diamond");
  });

  it("keys diagram detection strictly on kind/render_mode — ignores raw .excalidraw file uploads (M17)", () => {
    expect(isDiagramArtifact({ kind: "diagram", name: "board.excalidraw" })).toBe(true);
    expect(isDiagramArtifact({ render_mode: "diagram", name: "board.json" })).toBe(true);
    expect(isDiagramArtifact({ kind: "file", render_mode: "file", name: "uploaded.excalidraw" })).toBe(false);
    expect(isDiagramArtifact({ kind: "text", name: "foo.excalidraw" })).toBe(false);
  });

  it("parses both visible and opaque 409 newer_version conflicts safely (M3)", () => {
    const visible = parseDiagramVersionConflict(
      new ApiError(409, "Ben saved v2", {
        code: "newer_version",
        message: "Ben saved v2",
        version: 2,
        saved_by: "Ben",
        diagram_id: "art_2",
      }),
    );
    expect(visible?.version).toBe(2);
    expect(visible?.opaque).toBeUndefined();
    expect(visible?.diagram_id).toBe("art_2");

    const opaque = parseDiagramVersionConflict(
      new ApiError(409, "This diagram was updated while you were editing.", {
        code: "newer_version",
        message: "This diagram was updated while you were editing.",
      }),
    );
    expect(opaque?.opaque).toBe(true);
    expect(opaque?.version).toBeUndefined();
  });

  it("renders inline DiagramChatCard schematic thumbnail from meta.preview even without inline_content (L5)", () => {
    const artifact: Artifact = {
      artifact_id: "art_dg_42",
      series_id: "art_dg_42",
      version: 2,
      name: "system-architecture.excalidraw",
      title: "System Architecture",
      kind: "diagram",
      render_mode: "diagram",
      size_bytes: 1200,
      created_at: "2026-12-25T00:00:00Z",
      meta: {
        description: "Edge, Core, and Storage",
        node_count: 2,
        edge_count: 1,
        preview: [
          {
            id: "n1",
            type: "rectangle",
            x: 20,
            y: 20,
            width: 140,
            height: 60,
            backgroundColor: "#dbeafe",
            strokeColor: "#1d4ed8",
          },
          {
            id: "n1_lbl",
            type: "text",
            x: 40,
            y: 40,
            width: 100,
            height: 20,
            text: "Edge API",
            containerId: "n1",
            strokeColor: "#1d4ed8",
          },
          {
            id: "n2",
            type: "ellipse",
            x: 260,
            y: 20,
            width: 140,
            height: 60,
            backgroundColor: "#dcfce7",
            strokeColor: "#15803d",
          },
          {
            id: "e1",
            type: "arrow",
            x: 165,
            y: 50,
            width: 90,
            height: 1,
            points: [
              [0, 0],
              [90, 0],
            ],
            strokeColor: "#334155",
            endArrowhead: "arrow",
          },
        ],
      },
    };
    render(<DiagramChatCard artifact={artifact} />);
    expect(screen.getByTestId("diagram-chat-card")).toBeTruthy();
    expect(screen.getByText("System Architecture")).toBeTruthy();
    expect(screen.getByText("v2")).toBeTruthy();
    expect(screen.getByText("Edge API")).toBeTruthy();
    expect(screen.getByRole("img", { name: /diagram preview/i })).toBeTruthy();
  });

  it("refuses to render an empty saveable canvas when embedded diagram content fails to parse (M18)", () => {
    const artifact: Artifact = {
      artifact_id: "art_dg_bad",
      series_id: "art_dg_bad",
      version: 1,
      name: "broken.excalidraw",
      title: "Broken Diagram",
      kind: "diagram",
      render_mode: "diagram",
      size_bytes: 10,
      created_at: "2026-12-25T00:00:00Z",
    };
    render(<EmbeddedDiagramPanel artifact={artifact} content="{not valid json" />);
    expect(screen.getByText(/Could not parse diagram JSON/i)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /save v/i })).toBeNull();
  });
});
