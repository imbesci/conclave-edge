import { computed, Directive, input } from "@angular/core";
import { BrnButton } from "@spartan-ng/brain/button";
import { BrnSeparator } from "@spartan-ng/brain/separator";
import { cva, type VariantProps } from "class-variance-authority";
import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

/** Spartan/UI Helm class merger combining clsx + tailwind-merge. */
export function hlm(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg text-sm font-medium transition-all duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-45 cursor-pointer select-none",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground shadow-xs hover:bg-primary/90 active:scale-[0.99]",
        secondary:
          "bg-secondary text-secondary-foreground border border-border/80 hover:bg-secondary/80",
        outline:
          "border border-border bg-card text-foreground shadow-2xs hover:bg-accent hover:text-accent-foreground",
        ghost:
          "text-muted-foreground hover:bg-accent hover:text-foreground",
        accent:
          "bg-blue-600 text-white shadow-xs hover:bg-blue-600/90 dark:bg-blue-500 dark:hover:bg-blue-500/90 active:scale-[0.99]",
        destructive:
          "bg-destructive text-white shadow-xs hover:bg-destructive/90",
      },
      size: {
        default: "h-9 px-3.5",
        sm: "h-8 px-2.5 text-xs rounded-md",
        lg: "h-10 px-5",
        icon: "h-8 w-8 p-0 rounded-md",
      },
    },
    defaultVariants: {
      variant: "outline",
      size: "default",
    },
  },
);

export type ButtonVariants = VariantProps<typeof buttonVariants>;

@Directive({
  selector: "button[hlmBtn], a[hlmBtn]",
  hostDirectives: [{ directive: BrnButton, inputs: ["disabled"] }],
  host: {
    "[class]": "_computedClass()",
  },
})
export class HlmButtonDirective {
  readonly variant = input<ButtonVariants["variant"]>("outline");
  readonly size = input<ButtonVariants["size"]>("default");
  readonly userClass = input<ClassValue>("", { alias: "class" });

  protected readonly _computedClass = computed(() =>
    hlm(buttonVariants({ variant: this.variant(), size: this.size() }), this.userClass()),
  );
}

export const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium tracking-tight transition-colors",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary text-primary-foreground",
        secondary: "border-border bg-secondary text-secondary-foreground",
        outline: "border-border bg-card text-muted-foreground",
        accent:
          "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-300",
        success:
          "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300",
        warning:
          "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300",
        destructive:
          "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300",
      },
    },
    defaultVariants: {
      variant: "secondary",
    },
  },
);

export type BadgeVariants = VariantProps<typeof badgeVariants>;

@Directive({
  selector: "[hlmBadge]",
  host: {
    "[class]": "_computedClass()",
  },
})
export class HlmBadgeDirective {
  readonly variant = input<BadgeVariants["variant"]>("secondary");
  readonly userClass = input<ClassValue>("", { alias: "class" });

  protected readonly _computedClass = computed(() =>
    hlm(badgeVariants({ variant: this.variant() }), this.userClass()),
  );
}

@Directive({
  selector: "[hlmInput]",
  host: {
    "[class]": "_computedClass()",
  },
})
export class HlmInputDirective {
  readonly userClass = input<ClassValue>("", { alias: "class" });

  protected readonly _computedClass = computed(() =>
    hlm(
      "flex h-9 w-full rounded-lg border border-input bg-card px-3 py-1.5 text-sm text-foreground shadow-2xs transition-colors placeholder:text-muted-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:border-ring disabled:cursor-not-allowed disabled:opacity-50",
      this.userClass(),
    ),
  );
}

@Directive({
  selector: "[hlmSeparator]",
  hostDirectives: [{ directive: BrnSeparator, inputs: ["orientation", "decorative"] }],
  host: {
    "[class]": "_computedClass()",
  },
})
export class HlmSeparatorDirective {
  readonly orientation = input<"horizontal" | "vertical">("horizontal");
  readonly userClass = input<ClassValue>("", { alias: "class" });

  protected readonly _computedClass = computed(() =>
    hlm(
      "shrink-0 bg-border",
      this.orientation() === "vertical" ? "w-px h-full" : "h-px w-full",
      this.userClass(),
    ),
  );
}
