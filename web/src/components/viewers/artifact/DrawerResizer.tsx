import { type DrawerResizerProps } from "./artifact-types";
import { MIN_WIDTH } from "./drawer-width";

export function DrawerResizer({ drawerSize, toggleExpand }: DrawerResizerProps) {
  const { drawerWidth, maxDrawerWidth, persistWidth, startResize } = drawerSize;

  return (
    <div
      className="aside-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize document viewer"
      aria-valuemin={MIN_WIDTH}
      aria-valuemax={maxDrawerWidth}
      aria-valuenow={drawerWidth}
      tabIndex={0}
      onPointerDown={startResize}
      onDoubleClick={toggleExpand}
      onKeyDown={(e) => {
        if (e.key === "Home" || e.key === "End") {
          e.preventDefault();
          persistWidth(e.key === "End" ? maxDrawerWidth : MIN_WIDTH);
          return;
        }
        const step = e.key === "ArrowLeft" ? 20 : e.key === "ArrowRight" ? -20 : 0;
        if (!step) return;
        e.preventDefault();
        persistWidth(drawerWidth + step);
      }}
      title="Drag to resize, double-click for full width"
    />
  );
}
