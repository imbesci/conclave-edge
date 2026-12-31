import type { GridColumn } from "@/lib/grids/grid-types";
import { useState, useEffect } from "react";

export function useColumnMenu() {
  const [colMenu, setColMenu] = useState<{ col: GridColumn; x: number; y: number } | null>(null);
  useEffect(() => {
    if (!colMenu) return;
    const onDoc = () => setColMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setColMenu(null);
    };
    window.addEventListener("click", onDoc);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", onDoc);
      window.removeEventListener("keydown", onKey);
    };
  }, [colMenu]);
  return { colMenu, setColMenu };
}
