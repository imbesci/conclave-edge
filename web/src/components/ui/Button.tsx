import { cn } from "@/lib/utils";
import { cva, type VariantProps } from "class-variance-authority";
import type { ButtonHTMLAttributes } from "react";

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[6px] text-sm font-medium transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/70 focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-40 cursor-pointer select-none",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground border border-transparent hover:opacity-88",
        secondary:
          "bg-secondary text-secondary-foreground border border-border hover:border-[var(--line-strong)] hover:bg-accent",
        outline:
          "border border-border bg-card text-foreground hover:border-[var(--line-strong)] hover:bg-accent",
        ghost: "text-muted-foreground hover:bg-accent hover:text-foreground",
        accent: "bg-primary text-primary-foreground border border-transparent font-medium hover:opacity-88",
        destructive: "bg-destructive text-white border border-transparent hover:opacity-90",
      },
      size: {
        default: "h-8 px-3 text-[13px]",
        sm: "h-7 px-2.5 text-xs rounded-[6px]",
        lg: "h-9 px-4 text-[13.5px]",
        icon: "h-8 w-8 p-0 rounded-[6px]",
      },
    },
    defaultVariants: {
      variant: "outline",
      size: "default",
    },
  },
);

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof buttonVariants>;

export function Button({ className, variant, size, type = "button", ...props }: ButtonProps) {
  return <button type={type} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
