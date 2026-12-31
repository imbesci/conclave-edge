import type { XlsxViewer } from "@extend-ai/react-xlsx/vanilla";
import { toast } from "sonner";
import { enterText } from "@/lib/files/sheet-cells";
import type { MountedHandle } from "../../office-viewer-types";
import type { MountedViewer, MountingPlace } from "./mounting-types";
import { focusCell, trackWantedRange } from "./workbook-places";
import { trackSelection } from "./workbook-selection";

type XlsxLibrary = typeof import("@extend-ai/react-xlsx/vanilla");
type XlsxController = NonNullable<ReturnType<XlsxViewer["getController"]>>;

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export function mountWorkbook(library: XlsxLibrary, place: MountingPlace): MountedViewer {
  const { el, bytes, fileName, isDark, isCurrent, view, updateDirty } = place;
  const viewer = library.createXlsxViewer(el, {
    file: bytes,
    fileName,
    readOnly: true,
    isDark,
    height: "100%",
    showDefaultToolbar: false,
    rounded: false,
    loadingState: "",
  });
  const places = trackWantedRange(library, viewer);
  const selection = trackSelection(view);
  let firstRevision: number | null = null;

  const unsubscribe = viewer.subscribe(() => {
    if (!isCurrent()) return;
    const ctrl = viewer.getController();
    markReady(ctrl, view);
    if (!ctrl || ctrl.isLoading) return;
    places.arrive();
    view.setZoom(Math.round(ctrl.zoomScale));
    showTabs(ctrl, view);
    if (firstRevision === null) firstRevision = ctrl.revision;
    else updateDirty(ctrl.revision !== firstRevision);
    selection.showSelection(ctrl);
  });
  markReady(viewer.getController(), view);

  return {
    unsubscribe,
    handle: {
      ...viewerCommands(library, viewer),
      goTo: places.goTo,
      focusAnchor: (anchor) => focusCell(viewer, anchor, places.goTo),
      destroy: () => {
        selection.stop();
        viewer.destroy();
      },
    },
  };
}

function markReady(ctrl: ReturnType<XlsxViewer["getController"]>, view: MountingPlace["view"]) {
  if (ctrl?.error) view.setInitError(ctrl.error.message);
  if (ctrl?.isLoadDeferred || (ctrl && !ctrl.isLoading && ctrl.tabs.length > 0)) view.setViewerReady(true);
}

function showTabs(ctrl: XlsxController, view: MountingPlace["view"]) {
  const active = ctrl.activeTabIndex;
  const list = ctrl.tabs
    .filter((tab) => !tab.visibility || tab.visibility === "visible")
    .map(({ index, name }) => ({ index, name }));
  view.setTabs((was) =>
    was.active === active && JSON.stringify(was.list) === JSON.stringify(list) ? was : { list, active },
  );
}

function viewerCommands(library: XlsxLibrary, viewer: XlsxViewer): Omit<MountedHandle, "destroy"> {
  return {
    kind: "xlsx",
    setEditable: (on) => viewer.setOptions({ readOnly: !on }),
    setDark: (dark) => viewer.setOptions({ isDark: dark }),
    recalculate: () => viewer.getController()?.recalculate(),
    showFormulas: (on) =>
      viewer.setOptions({ formatDisplayedCell: on ? (cell) => cell.formula ?? undefined : undefined }),
    openTab: (index) => viewer.getController()?.setActiveTabIndex(index),
    zoom: (step) => {
      const ctrl = viewer.getController();
      if (step > 0) ctrl?.zoomIn();
      else if (step < 0) ctrl?.zoomOut();
      else ctrl?.resetZoom();
    },
    enter: (address, text) => {
      const ctrl = viewer.getController();
      const at = library.parseXlsxRange(address)?.range.start;
      if (ctrl && at && enterText(ctrl, at, text))
        toast.warning(`${address} was kept as text`, {
          description: `${text.trim()} can be read month first or day first. Type it as year-month-day, such as 2025-03-31.`,
        });
    },
    exportBytes: async () => {
      const bytes = await viewer.getController()?.getXlsxBytes();
      return bytes ? new Blob([bytes.slice()], { type: XLSX_TYPE }) : null;
    },
    highlightCells: (refs, autoScroll) => {
      const ctrl = viewer.getController();
      if (!ctrl || ctrl.isLoading) return;
      try {
        if (refs.length === 0) ctrl.clearHighlightedRanges();
        else ctrl.highlightRanges(refs, { autoScroll });
      } catch {}
    },
  };
}
