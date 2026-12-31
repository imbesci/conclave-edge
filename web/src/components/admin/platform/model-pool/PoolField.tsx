import { INPUT_CLS } from "./model-pool-editor-constants";

export function PoolField({
  label,
  of,
  className,
  ...input
}: { label: string; of?: string } & React.ComponentProps<"input">) {
  return (
    <label className={`flex min-w-0 flex-col gap-0.5 ${className ?? ""}`}>
      <span className="lbl">{label}</span>
      <input aria-label={of ? `${label} of ${of}` : label} className={`${INPUT_CLS} w-full`} {...input} />
    </label>
  );
}
