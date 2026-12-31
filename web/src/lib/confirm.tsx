import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useId, useRef } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";

import { Button } from "@/components/ui/primitives";

export type ConfirmRequest = {
  title: string;
  body?: string;
  confirm: string;
  cancel?: string;
  danger?: boolean;
};

type Open = {
  id: number;
  request: ConfirmRequest;
  answer: (yes: boolean, preempted?: boolean) => void;
  returnTo: Element | null;
};

let host: HTMLElement | null = null;
let root: Root | null = null;
let open: Open | null = null;
let asked = 0;

function ConfirmDialog({
  isOpen,
  request,
  returnTo,
  answer,
  onClosed,
}: {
  isOpen: boolean;
  request: ConfirmRequest;
  returnTo: Element | null;
  answer: (yes: boolean) => void;
  onClosed: () => void;
}) {
  const id = useId();
  const contentRef = useRef<HTMLDivElement>(null);
  const focusDefault = () => {
    const sel = request.danger ? "[data-confirm-cancel]" : "[data-confirm-ok]";
    contentRef.current?.querySelector<HTMLButtonElement>(sel)?.focus();
  };
  useEffect(() => {
    if (isOpen) focusDefault();
  }, [isOpen]);
  return (
    <Dialog.Root
      open={isOpen}
      onOpenChange={(next) => {
        if (!next) answer(false);
      }}
    >
      <Dialog.Portal container={host ?? undefined}>
        <Dialog.Overlay
          className="overlay confirm-overlay"
          onClick={(e) => e.target === e.currentTarget && answer(false)}
        >
          <Dialog.Content
            ref={contentRef}
            className="dialog confirm-dialog"
            role="alertdialog"
            aria-labelledby={`${id}t`}
            aria-describedby={request.body ? `${id}b` : undefined}
            data-testid="conclave-confirm"
            onOpenAutoFocus={(e) => {
              e.preventDefault();
              focusDefault();
            }}
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              if (returnTo instanceof HTMLElement && returnTo.isConnected) {
                returnTo.focus({ preventScroll: true });
              }
              onClosed();
            }}
          >
            <Dialog.Title asChild>
              <h2 id={`${id}t`}>{request.title}</h2>
            </Dialog.Title>
            {request.body && (
              <Dialog.Description asChild>
                <p id={`${id}b`}>{request.body}</p>
              </Dialog.Description>
            )}
            <div className="confirm-actions">
              <Button data-confirm-cancel autoFocus={request.danger} onClick={() => answer(false)}>
                {request.cancel ?? "Cancel"}
              </Button>
              <Button
                data-confirm-ok
                autoFocus={!request.danger}
                variant={request.danger ? "destructive" : "accent"}
                onClick={() => answer(true)}
              >
                {request.confirm}
              </Button>
            </div>
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function confirmDialog(request: ConfirmRequest): Promise<boolean> {
  const returnTo = open ? open.returnTo : document.activeElement;
  open?.answer(false, true);
  if (!host?.isConnected) {
    root?.unmount();
    host = document.body.appendChild(document.createElement("div"));
    for (const type of ["pointerdown", "mousedown"]) host.addEventListener(type, (e) => e.stopPropagation());
    root = createRoot(host);
  }
  return new Promise((resolve) => {
    const id = ++asked;
    const mine: Open = {
      id,
      request,
      returnTo,
      answer: (yes, preempted = false) => {
        if (open !== mine) return;
        open = null;
        if (preempted) {
          resolve(yes);
          return;
        }
        const closeEl = (
          <ConfirmDialog
            key={id}
            isOpen={false}
            request={request}
            returnTo={returnTo}
            answer={() => {}}
            onClosed={() => {
              if (!open) root?.render(null);
            }}
          />
        );
        try {
          flushSync(() => root!.render(closeEl));
        } catch {
          root!.render(closeEl);
        }
        const restore = () => {
          if (!open && returnTo instanceof HTMLElement && returnTo.isConnected) {
            returnTo.focus({ preventScroll: true });
          }
        };
        restore();
        window.setTimeout(restore, 0);
        resolve(yes);
      },
    };
    open = mine;
    root!.render(
      <ConfirmDialog
        key={id}
        isOpen
        request={request}
        returnTo={returnTo}
        answer={(yes) => mine.answer(yes)}
        onClosed={() => {}}
      />,
    );
  });
}

window.addEventListener(
  "keydown",
  (e) => {
    if (!open || !host) return;
    e.stopImmediatePropagation();
    if (e.key === "Escape") {
      e.preventDefault();
      open.answer(false);
    } else if (e.key === "Tab") {
      e.preventDefault();
      const buttons = [...host.querySelectorAll("button")];
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
      buttons[(at + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length]?.focus();
    }
  },
  true,
);
