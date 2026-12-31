import { toast } from "sonner";

const PATCHED = Symbol("conclave.toastDefaults");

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
