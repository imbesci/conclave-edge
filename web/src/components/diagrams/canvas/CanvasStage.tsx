import type { DiagramDocument } from "@/lib/diagrams/diagram-types";
import { MainMenu, WelcomeScreen, Excalidraw } from "@excalidraw/excalidraw";
import type { AppState, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

type CanvasStageProps = {
  initialDocument: DiagramDocument;
  readOnly: boolean;
  compact: boolean;
  effectiveLive: boolean;
  isDark: boolean;
  ready: boolean;
  handleChange: (elements: readonly unknown[], appState?: AppState) => void;
  handlePointerUpdate: (payload: {
    pointer: { x: number; y: number; tool: "pointer" | "laser" };
    button: "up" | "down";
  }) => void;
  handleExcalidrawApi: (api: ExcalidrawImperativeAPI) => void;
};
export function CanvasStage({
  initialDocument,
  readOnly,
  compact,
  effectiveLive,
  isDark,
  ready,
  handleChange,
  handlePointerUpdate,
  handleExcalidrawApi,
}: CanvasStageProps) {
  return (
    <div
      className="dg-canvas-stage relative flex-1 min-w-0 min-h-0 h-full"
      data-testid="conclave-diagram-canvas"
      data-ready={ready ? "true" : "false"}
    >
      <Excalidraw
        excalidrawAPI={handleExcalidrawApi}
        initialData={{
          elements: (initialDocument.elements ?? []) as never,
          appState: {
            viewBackgroundColor:
              (initialDocument.appState?.viewBackgroundColor as string | undefined) ?? "#ffffff",
            ...(typeof initialDocument.appState?.gridSize === "number"
              ? { gridSize: initialDocument.appState.gridSize }
              : {}),
          },
          scrollToContent: true,
        }}
        theme={isDark ? "dark" : "light"}
        viewModeEnabled={readOnly || !effectiveLive}
        isCollaborating={effectiveLive}
        aiEnabled={false}
        validateEmbeddable={() => false}
        onChange={handleChange}
        onPointerUpdate={handlePointerUpdate}
        UIOptions={{
          tools: { image: false },
          canvasActions: {
            loadScene: false,
            saveToActiveFile: false,
            saveAsImage: !compact,
            export: false,
            toggleTheme: false,
          },
        }}
      >
        <MainMenu>
          <MainMenu.DefaultItems.ClearCanvas />
          <MainMenu.DefaultItems.Export />
          <MainMenu.DefaultItems.SaveAsImage />
          <MainMenu.DefaultItems.ChangeCanvasBackground />
        </MainMenu>
        <WelcomeScreen>
          <WelcomeScreen.Hints.ToolbarHint />
          <WelcomeScreen.Center>
            <WelcomeScreen.Center.Heading>
              Draw with teammates &amp; Conclave agents
            </WelcomeScreen.Center.Heading>
          </WelcomeScreen.Center>
        </WelcomeScreen>
      </Excalidraw>
    </div>
  );
}
