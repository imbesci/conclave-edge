import { cn } from "@/lib/utils";

export function CheckItem({
  type = "checkbox",
  name,
  checked,
  onChange,
  label,
  className,
}: {
  type?: "checkbox" | "radio";
  name?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  className?: string;
}) {
  return (
    <label
      className={cn(
        "inline-flex items-center gap-1.5 text-[13px] text-[var(--text)] cursor-pointer",
        className,
      )}
    >
      <input type={type} name={name} checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}
