import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { memoriesApi } from "@/lib/memories/memories-api";
import { type EligibleMemoriesResponse } from "@/lib/memories/memory-types";
import { PreflightHeader } from "./PreflightHeader";
import { PreflightMemories } from "./PreflightMemories";

type MemoryPreflightDrawerProps = {
  open?: boolean;
  spaceId: string;
  threadRootId?: string;
  prompt?: string;
  draftText?: string;
  onClose: () => void;
  onManageMemories: (memoryId?: string) => void;
};

type UseEligibleMemoriesOptions = {
  open: boolean;
  spaceId: string;
  threadRootId: string | undefined;
  onClose: () => void;
  effectivePrompt: string | undefined;
};

function useEligibleMemories({
  open,
  spaceId,
  threadRootId,
  onClose,
  effectivePrompt,
}: UseEligibleMemoriesOptions) {
  const [data, setData] = useState<EligibleMemoriesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!open) return;
    setLoading(true);
    setError(null);
    try {
      const res = await memoriesApi.eligible(spaceId, {
        threadRootId,
        prompt: effectivePrompt,
      });
      setData(res);
    } catch (err) {
      setError((err as Error).message || "Could not inspect eligible memories.");
    } finally {
      setLoading(false);
    }
  }, [open, spaceId, threadRootId, effectivePrompt]);
  useEffect(() => {
    void load();
  }, [load]);
  const panelRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panelRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
        return;
      }
      if (e.key === "Tab" && panelRef.current) {
        const focusables = Array.from(
          panelRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusables.length === 0) {
          e.preventDefault();
          panelRef.current.focus();
          return;
        }
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        if (e.shiftKey) {
          if (document.activeElement === first || document.activeElement === panelRef.current) {
            e.preventDefault();
            last.focus();
          }
        } else if (document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      previouslyFocused?.focus();
    };
  }, [open, onClose]);
  return { data, loading, error, panelRef };
}

export function MemoryPreflightDrawer({
  open = true,
  spaceId,
  threadRootId,
  prompt,
  draftText,
  onClose,
  onManageMemories,
}: MemoryPreflightDrawerProps) {
  const effectivePrompt = (prompt ?? draftText ?? "").trim() || undefined;
  const { data, loading, error, panelRef } = useEligibleMemories({
    open,
    spaceId,
    threadRootId,
    onClose,
    effectivePrompt,
  });
  const [exclusionsOpen, setExclusionsOpen] = useState(false);
  if (!open) return null;
  const drawerContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="What memories this task can source"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 95,
        background: "rgba(9, 9, 11, 0.56)",
        backdropFilter: "blur(2px)",
        display: "flex",
        justifyContent: "flex-end",
      }}
      onClick={onClose}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        style={{
          width: "min(480px, 94vw)",
          height: "100%",
          background: "var(--panel)",
          color: "var(--text)",
          borderLeft: "1px solid var(--line)",
          boxShadow: "var(--shadow-float)",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          outline: "none",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <PreflightHeader onClose={onClose} onManageMemories={onManageMemories} data={data} />

        <PreflightMemories
          onManageMemories={onManageMemories}
          data={data}
          loading={loading}
          error={error}
          exclusionsOpen={exclusionsOpen}
          setExclusionsOpen={setExclusionsOpen}
        />
      </div>
    </div>
  );
  return typeof document !== "undefined" ? createPortal(drawerContent, document.body) : drawerContent;
}
