import { toast } from "sonner";

const PATCHED = Symbol("conclave.toastDefaults");

/**
 * Keep routine success/info toasts brisk (2.5s via <Toaster duration={2500} />),
 * while giving error and warning toasts enough reading time for server details.
 */
export function configureToastDefaults(): void {
  const fn = toast as typeof toast & { [PATCHED]?: boolean };
  if (fn[PATCHED]) return;
  fn[PATCHED] = true;

  const origError = toast.error;
  toast.error = ((message, data) =>
    origError(
      message,
      data?.duration !== undefined ? data : { ...data, duration: 6500 },
    )) as typeof toast.error;

  const origWarning = toast.warning;
  toast.warning = ((message, data) =>
    origWarning(
      message,
      data?.duration !== undefined ? data : { ...data, duration: 5000 },
    )) as typeof toast.warning;
}
