import { useState } from "react";
import type { SelectionSum } from "@/lib/calculators/formula-refs";
import type { ReviewAnchor } from "@/lib/review/review-types";
import type { SheetCell } from "../SheetBar";
import type { SaveConflict, SheetTabs } from "../office-viewer-types";

export function useViewerState() {
  const [loading, setLoading] = useState(true);
  const [viewerReady, setViewerReady] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveConflict, setSaveConflict] = useState<SaveConflict | null>(null);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [selectedAnchor, setSelectedAnchor] = useState<ReviewAnchor | null>(null);
  const [currentSlide, setCurrentSlide] = useState<number>(1);
  const [cell, setCell] = useState<SheetCell | null>(null);
  const [cameFrom, setCameFrom] = useState<SheetCell | null>(null);
  const [sums, setSums] = useState<SelectionSum | null>(null);
  const [tabs, setTabs] = useState<SheetTabs>({ list: [], active: 0 });
  const [zoom, setZoom] = useState(100);
  const [formulasShown, setFormulasShown] = useState(false);

  const reset = () => {
    setLoading(true);
    setViewerReady(false);
    setInitError(null);
    setSaveError(null);
    setSaveConflict(null);
    setSaveStatus(null);
    setEditMode(false);
    setSelectedAnchor(null);
    setCurrentSlide(1);
    setCell(null);
    setCameFrom(null);
    setSums(null);
    setZoom(100);
    setFormulasShown(false);
  };

  return {
    loading,
    setLoading,
    viewerReady,
    setViewerReady,
    initError,
    setInitError,
    saveError,
    setSaveError,
    saveConflict,
    setSaveConflict,
    saveStatus,
    setSaveStatus,
    editMode,
    setEditMode,
    selectedAnchor,
    setSelectedAnchor,
    currentSlide,
    setCurrentSlide,
    cell,
    setCell,
    cameFrom,
    setCameFrom,
    sums,
    setSums,
    tabs,
    setTabs,
    zoom,
    setZoom,
    formulasShown,
    setFormulasShown,
    reset,
  };
}
