import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { api, type ArtifactDetail, type Me } from "@/lib/api";
import { diagramsApi } from "@/lib/diagrams/diagrams-api";
import { type DiagramDetail } from "@/lib/diagrams/diagram-types";
import { reviewApi } from "@/lib/review/review-api";
import { DiagramView } from "./DiagramView";

vi.mock("../canvas/DiagramCanvas", () => ({ DiagramCanvas: () => null }));

const diagram = (id: string) =>
  ({
    diagram_id: id,
    artifact_id: id,
    series_id: `ser_${id}`,
    version: 1,
    parent_diagram_id: null,
    latest_diagram_id: id,
    space_id: "sp_1",
    space_name: "Deal room",
    title: `Diagram ${id}`,
    description: "",
    can_edit: true,
    versions: [],
    document: { type: "excalidraw", version: 2, elements: [] },
  }) as unknown as DiagramDetail;

const details = (id: string) =>
  ({
    artifact: {
      artifact_id: id,
      space_id: "sp_1",
      name: `${id}.excalidraw`,
      title: `Diagram ${id}`,
      kind: "diagram",
      render_mode: "diagram",
      version: 1,
    },
    versions: [],
    chunks: [],
    comments: [
      {
        comment_id: `cmt_${id}`,
        artifact_id: id,
        author: "bob",
        author_name: "Bob",
        body: `Comment on ${id}`,
        status: "open",
        anchor: {},
        created_at: "2026-01-10T10:05:00Z",
      },
    ],
  }) as unknown as ArtifactDetail;

const props = { me: { principal_id: "alice" } as Me, spaces: [], navigate: vi.fn() };
const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });

describe("DiagramView comments when switching diagrams", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(diagramsApi, "get").mockImplementation(async (id) => diagram(id));
    vi.spyOn(api, "space").mockResolvedValue({ people: [] } as never);
  });

  it("ignores the previous diagram's comments when they arrive late, so a new comment goes to the shown diagram", async () => {
    let releaseA = () => {};
    const aReady = new Promise<void>((resolve) => {
      releaseA = resolve;
    });
    vi.spyOn(api, "artifactDetail").mockImplementation(async (_space, id) => {
      if (id === "art_A") await aReady;
      return details(id);
    });
    const add = vi.spyOn(reviewApi, "addComment").mockResolvedValue({} as never);

    const { rerender } = render(<DiagramView {...props} diagramId="art_A" />);
    await screen.findByDisplayValue("Diagram art_A");
    rerender(<DiagramView {...props} diagramId="art_B" />);
    await screen.findByDisplayValue("Diagram art_B");
    await settle();
    releaseA();
    await settle();

    fireEvent.click(screen.getByRole("button", { name: /Comments/ }));
    await screen.findByText("Comment on art_B");
    expect(screen.queryByText("Comment on art_A")).toBeNull();
    fireEvent.change(screen.getByPlaceholderText(/comment/i), { target: { value: "Looks wrong" } });
    fireEvent.click(screen.getByRole("button", { name: /^(Add )?comment$/i }));
    await waitFor(() => expect(add).toHaveBeenCalled());
    expect(add.mock.calls[0]![1]).toBe("art_B");
  });

  it("does not keep the previous diagram's comments open while the next one's load or fail", async () => {
    vi.spyOn(api, "artifactDetail").mockImplementation(async (_space, id) => {
      if (id === "art_B") throw new Error("offline");
      return details(id);
    });
    const { rerender } = render(<DiagramView {...props} diagramId="art_A" />);
    await screen.findByDisplayValue("Diagram art_A");
    fireEvent.click(await screen.findByRole("button", { name: /Comments/ }));
    await screen.findByText("Comment on art_A");
    rerender(<DiagramView {...props} diagramId="art_B" />);
    await screen.findByDisplayValue("Diagram art_B");
    await settle();
    expect(screen.queryByText("Comment on art_A")).toBeNull();
  });
});
