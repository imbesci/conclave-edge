import { SignIn } from "@/components/sign-in/SignIn";
import * as Dialog from "@radix-ui/react-dialog";
import type { ShortcutsDialogProps } from "./app-types";

export function ShortcutsDialog({ sessionBootstrap }: ShortcutsDialogProps) {
  const { authMode, authError, bootstrapSession } = sessionBootstrap;

  return (
    <Dialog.Root open>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" style={{ zIndex: 120 }} data-testid="conclave-reauth-overlay">
          <Dialog.Content
            aria-label="Session expired — sign in again"
            aria-describedby={undefined}
            className="outline-none"
            onOpenAutoFocus={(e) => {
              const root =
                e.currentTarget instanceof Element
                  ? e.currentTarget
                  : e.target instanceof Element
                    ? e.target
                    : null;
              const target = root?.querySelector<HTMLElement>(
                'input:not([type="hidden"]):not(:disabled), button.signin-user-btn',
              );
              if (target) {
                e.preventDefault();
                target.focus();
              }
            }}
            onEscapeKeyDown={(e) => e.preventDefault()}
            onPointerDownOutside={(e) => e.preventDefault()}
            onInteractOutside={(e) => e.preventDefault()}
          >
            <Dialog.Title className="sr-only">Session expired — sign in again</Dialog.Title>
            <SignIn
              authMode={authMode}
              error={authError}
              isReauth
              onSignedIn={() => void bootstrapSession(true)}
            />
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
