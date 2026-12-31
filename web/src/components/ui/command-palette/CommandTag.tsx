import { cn } from "@/lib/utils";
import { type TagTone, TAG_TONE } from "./command-palette-types";

export const Tag = ({ label, tone = "default" }: { label: string; tone?: TagTone }) => (
  <span
    className={cn(
      "inline-flex items-center whitespace-nowrap rounded-full border px-1.5 py-px text-[10.5px] font-medium",
      TAG_TONE[tone],
    )}
  >
    {label}
  </span>
);
