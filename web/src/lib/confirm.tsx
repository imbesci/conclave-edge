import { useId } from "react";
import { createRoot, type Root } from "react-dom/client";

import { Button } from "@/components/ui/primitives";

export type ConfirmRequest = {
  /** The question, e.g. `Archive “Q4 review”?` */
  title: string;
  /** What happens next, or what stays safe. */
  body?: string;
  /** The action itself, e.g. "Archive". Never "OK". */
  confirm: string;
  cancel?: string;
  /** Something is deleted or lost: the button is red and the safe choice has focus. */
  danger?: boolean;
};

type Open = { request: ConfirmRequest; answer: (yes: boolean) => void; returnTo: Element | null };

let host: HTMLElement | null = null;
let root: Root | null = null;
let open: Open | null = null;
let asked = 0;

function ConfirmDialog({ request, answer }: Pick<Open, "request" | "answer">) {
  const id = useId();
  return (
    <div className="overlay confirm-overlay" onClick={(e) => e.target === e.currentTarget && answer(false)}>
      <div
        className="dialog confirm-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={`${id}t`}
        aria-describedby={request.body ? `${id}b` : undefined}
        data-testid="conclave-confirm"
      >
        <h2 id={`${id}t`}>{request.title}</h2>
        {request.body && <p id={`${id}b`}>{request.body}</p>}
        <div className="confirm-actions">
          <Button autoFocus={request.danger} onClick={() => answer(false)}>
            {request.cancel ?? "Cancel"}
          </Button>
          <Button
            autoFocus={!request.danger}
            variant={request.danger ? "destructive" : "accent"}
            onClick={() => answer(true)}
          >
            {request.confirm}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Asks in the app's own dialog. Use this instead of `window.confirm`. A new question takes the place of an open one. */
export function confirmDialog(request: ConfirmRequest): Promise<boolean> {
  const returnTo = open ? open.returnTo : document.activeElement;
  open?.answer(false);
  if (!host?.isConnected) {
    root?.unmount();
    host = document.body.appendChild(document.createElement("div"));
    // Menus and panels close on a press outside them. Answering a question isn't one.
    for (const type of ["pointerdown", "mousedown"]) host.addEventListener(type, (e) => e.stopPropagation());
    root = createRoot(host);
  }
  return new Promise((resolve) => {
    const mine: Open = {
      request,
      returnTo,
      answer: (yes) => {
        if (open !== mine) return;
        open = null;
        root!.render(null);
        if (returnTo instanceof HTMLElement && returnTo.isConnected) returnTo.focus({ preventScroll: true });
        resolve(yes);
      },
    };
    open = mine;
    root!.render(<ConfirmDialog key={++asked} request={request} answer={mine.answer} />);
  });
}

// Added when this file loads, so it runs before every other shortcut. While a question is open, no other one works.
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
