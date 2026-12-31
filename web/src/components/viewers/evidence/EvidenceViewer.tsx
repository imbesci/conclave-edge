import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import * as Dialog from "@radix-ui/react-dialog";

import type { EvidenceRef } from "@/lib/api";
import type { ReviewAnchor } from "@/lib/review/review-types";
import { SpaceContext } from "@/lib/rooms/space-context";
import { hasOpenRadixDialog, setEvidencePanelOpen } from "../../ui/Modal";
import type { ArtifactDrawerHandle } from "../artifact/artifact-drawer-props";
import type { DiffRequest } from "../diff/diff-types";
import { useEvidencePanelBody } from "./useEvidencePanelBody";
import {
  CLOSE_EVIDENCE_EVENT,
  type EvidenceContext,
  type Opened,
  OpenEvidence,
} from "./evidence-viewer-types";

type UseEvidencePanelOptions = {
  me: string;
  routeKey: string;
  escapeDisabled: boolean;
  opened: Opened | null;
  setOpened: Dispatch<SetStateAction<Opened | null>>;
};

function useEvidencePanel({ me, routeKey, escapeDisabled, opened, setOpened }: UseEvidencePanelOptions) {
  const [jumpPage, setJumpPage] = useState<number | null>(null);
  const seqRef = useRef(0);
  const artifactRef = useRef<ArtifactDrawerHandle>(null);
  const [diffReq, setDiffReq] = useState<DiffRequest | null>(null);
  const [lineageReq, setLineageReq] = useState<{ artifactId?: string; messageId?: string } | null>(null);
  const open = useCallback(
    (evidence: EvidenceRef, context: EvidenceContext, anchor?: ReviewAnchor | null) => {
      const show = () => {
        setDiffReq(null);
        setLineageReq(null);
        setJumpPage(null);
        setOpened((prev) => ({
          evidence,
          context,
          anchor,
          seq: ++seqRef.current,
          overDialog: prev ? prev.overDialog : hasOpenRadixDialog(),
        }));
      };
      if (artifactRef.current) artifactRef.current.ifDiscardable(show);
      else show();
    },
    [],
  );
  const closeImmediate = useCallback(() => {
    setDiffReq(null);
    setLineageReq(null);
    setJumpPage(null);
    setOpened(null);
  }, []);
  const close = useCallback(() => {
    if (artifactRef.current) artifactRef.current.ifDiscardable(closeImmediate);
    else closeImmediate();
  }, [closeImmediate]);
  const prevRouteRef = useRef(routeKey);
  useEffect(() => {
    if (prevRouteRef.current !== routeKey) {
      prevRouteRef.current = routeKey;
      closeImmediate();
    }
  }, [routeKey, closeImmediate]);
  useEffect(() => {
    const onCloseEvent = (ev: Event) => {
      const force = Boolean((ev as CustomEvent<{ force?: boolean }>).detail?.force);
      if (force || !artifactRef.current) {
        closeImmediate();
        return;
      }
      let closed = false;
      artifactRef.current.ifDiscardable(() => {
        closed = true;
        closeImmediate();
      });
      if (!closed) ev.preventDefault();
    };
    window.addEventListener(CLOSE_EVIDENCE_EVENT, onCloseEvent);
    return () => {
      window.removeEventListener(CLOSE_EVIDENCE_EVENT, onCloseEvent);
    };
  }, [closeImmediate]);
  const { panelSpaceContext, panelBody } = useEvidencePanelBody({
    me,
    escapeDisabled,
    opened,
    jumpPage,
    setJumpPage,
    artifactRef,
    diffReq,
    setDiffReq,
    lineageReq,
    setLineageReq,
    open,
    closeImmediate,
    close,
  });
  return { diffReq, lineageReq, open, close, panelSpaceContext, panelBody };
}

export function EvidenceProvider({
  me = "",
  routeKey = "",
  escapeDisabled = false,
  children,
}: {
  me?: string;
  routeKey?: string;
  escapeDisabled?: boolean;
  children: ReactNode;
}) {
  const [opened, setOpened] = useState<Opened | null>(null);
  useEffect(() => {
    setEvidencePanelOpen(Boolean(opened));
    return () => setEvidencePanelOpen(false);
  }, [opened]);
  const { diffReq, lineageReq, open, close, panelSpaceContext, panelBody } = useEvidencePanel({
    me,
    routeKey,
    escapeDisabled,
    opened,
    setOpened,
  });
  return (
    <OpenEvidence.Provider value={open}>
      {children}
      {opened && (
        <SpaceContext value={panelSpaceContext}>
          {opened.overDialog ? (
            <Dialog.Root
              open
              modal={false}
              onOpenChange={(next) => {
                if (!next) close();
              }}
            >
              <Dialog.Portal>
                <Dialog.Content
                  className="evidence-panel outline-none"
                  aria-label="Source"
                  aria-describedby={undefined}
                  data-testid="evidence-panel"
                  onWheel={(e) => e.stopPropagation()}
                  onTouchMove={(e) => e.stopPropagation()}
                  onPointerDownOutside={(e) => e.preventDefault()}
                  onInteractOutside={(e) => e.preventDefault()}
                  onFocusOutside={(e) => e.preventDefault()}
                  onEscapeKeyDown={(e) => {
                    if (
                      escapeDisabled ||
                      diffReq ||
                      lineageReq ||
                      document.querySelector(".artifact-drawer.is-full") ||
                      (e.target instanceof Element && e.target.closest(".office-canvas"))
                    ) {
                      e.preventDefault();
                    }
                  }}
                >
                  <Dialog.Title className="sr-only">Source</Dialog.Title>
                  {panelBody}
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>
          ) : (
            <div
              className="evidence-panel"
              role="dialog"
              aria-label="Source"
              data-testid="evidence-panel"
              onWheel={(e) => e.stopPropagation()}
              onTouchMove={(e) => e.stopPropagation()}
            >
              {panelBody}
            </div>
          )}
        </SpaceContext>
      )}
    </OpenEvidence.Provider>
  );
}
