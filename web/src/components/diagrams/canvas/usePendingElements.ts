import type { ExcalidrawElementLike } from "@/lib/diagrams/diagram-types";
import { reconcileElements, CaptureUpdateAction } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { type RefObject, useCallback } from "react";
import { readAllElements, elementSig } from "./diagram-canvas-helpers";

type UsePendingElementsOptions = {
  apiRef: RefObject<ExcalidrawImperativeAPI | null>;
  ackedSigRef: RefObject<Map<string, string>>;
  ackedSeqRef: RefObject<Map<string, number>>;
  inFlightRef: RefObject<Map<string, Map<string, string>>>;
  rejectedSigRef: RefObject<Map<string, string>>;
  pendingSendRef: RefObject<ExcalidrawElementLike[] | null>;
  sendTimerRef: RefObject<number | undefined>;
  readOnlyRef: RefObject<boolean>;
  setDirty: (next: boolean) => void;
  runRemote: <T>(fn: () => T) => T;
  transmitElements: (els: readonly ExcalidrawElementLike[], resendUnacked?: boolean) => void;
};
export function usePendingElements({
  apiRef,
  ackedSigRef,
  ackedSeqRef,
  inFlightRef,
  rejectedSigRef,
  pendingSendRef,
  sendTimerRef,
  readOnlyRef,
  setDirty,
  runRemote,
  transmitElements,
}: UsePendingElementsOptions) {
  const flushPendingElements = useCallback(() => {
    if (sendTimerRef.current !== undefined) {
      window.clearTimeout(sendTimerRef.current);
      sendTimerRef.current = undefined;
    }
    const els = pendingSendRef.current;
    pendingSendRef.current = null;
    if (els) transmitElements(els, false);
  }, [transmitElements]);

  const reconcileBase = useCallback(
    (
      serverElements: ExcalidrawElementLike[],
      opts: {
        seq: number;
        replace: boolean;
        isSelf: boolean;
        preserveHigherSeq: boolean;
        clearRejected: boolean;
        forceDirty?: boolean;
        keepDirtyIfClean?: boolean;
      },
    ) => {
      const api = apiRef.current;
      if (!api) return;
      let unsent: ExcalidrawElementLike[] = [];
      runRemote(() => {
        const prevAcked = ackedSigRef.current;
        const prevSeqs = ackedSeqRef.current;
        const local = readAllElements(api);
        const isHigherSeq = (id: string) =>
          opts.preserveHigherSeq && opts.seq > 0 && (prevSeqs.get(id) ?? 0) > opts.seq;
        const localPreserve = local.filter((el) => {
          if (isHigherSeq(el.id)) return true;
          if (opts.replace || opts.isSelf) return false;
          return el.isDeleted ? prevAcked.has(el.id) : prevAcked.get(el.id) !== elementSig(el);
        });
        const merged =
          localPreserve.length > 0
            ? reconcileElements(localPreserve as never, serverElements as never, api.getAppState())
            : (serverElements as never);
        api.updateScene({ elements: merged, captureUpdate: CaptureUpdateAction.NEVER });

        const post = readAllElements(api);
        const postSeqIds = new Set(localPreserve.filter((e) => isHigherSeq(e.id)).map((e) => e.id));
        const unackedIds = new Set(localPreserve.filter((e) => !isHigherSeq(e.id)).map((e) => e.id));
        const serverById = new Map(serverElements.filter((e) => !e.isDeleted).map((e) => [e.id, e]));
        const nextAck = new Map<string, string>();
        const nextSeqs = new Map<string, number>();

        for (const el of post) {
          if (postSeqIds.has(el.id)) {
            if (!el.isDeleted) nextAck.set(el.id, elementSig(el));
            const s = prevSeqs.get(el.id);
            if (s) nextSeqs.set(el.id, s);
          } else {
            const srv = serverById.get(el.id);
            if (!el.isDeleted && srv && !unackedIds.has(el.id) && elementSig(srv) === elementSig(el)) {
              nextAck.set(el.id, elementSig(el));
              if (opts.seq > 0) nextSeqs.set(el.id, opts.seq);
            }
          }
        }
        for (const [sid, srv] of serverById.entries()) {
          if (!nextAck.has(sid) && !postSeqIds.has(sid)) {
            nextAck.set(sid, elementSig(srv));
            if (opts.seq > 0) nextSeqs.set(sid, opts.seq);
          }
        }
        ackedSigRef.current = nextAck;
        ackedSeqRef.current = nextSeqs;
        inFlightRef.current.clear();
        if (opts.clearRejected) rejectedSigRef.current.clear();

        unsent = post.filter(
          (el) =>
            !postSeqIds.has(el.id) &&
            (el.isDeleted ? nextAck.has(el.id) : nextAck.get(el.id) !== elementSig(el)),
        );
        const nextDirty = Boolean(opts.forceDirty) || unsent.length > 0 || postSeqIds.size > 0;
        if (nextDirty || !opts.keepDirtyIfClean) setDirty(nextDirty);
      });
      if (!opts.isSelf && !opts.replace && !readOnlyRef.current && unsent.length > 0) {
        transmitElements(unsent, true);
      }
    },
    [runRemote, setDirty, transmitElements],
  );
  return { flushPendingElements, reconcileBase };
}
