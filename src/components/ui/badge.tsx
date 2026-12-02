import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const badgeVariants = cva(
  // Selo do DS Viver de IA: pill 11px/500 em minúsculas (como o kit), navy em 3 tons (forte, suave, neutro). Nunca semáforo.
  "ds-pill inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[0.6875rem] font-medium lowercase leading-[1.5] tracking-[-0.004em] transition-colors focus:outline-none focus-visible:shadow-[var(--via-shadow-focus)]",
  {
    variants: {
      variant: {
        default: "border-transparent bg-[var(--via-navy-06)] text-[var(--via-text-primary)]",
        secondary: "border-transparent bg-[var(--via-gray-100)] text-[var(--via-text-muted)]",
        destructive: "border-transparent bg-[rgba(184,92,92,0.1)] text-[var(--via-coral-dark)]",
        outline: "border-[var(--via-border)] bg-transparent text-[var(--via-text-body)]",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

export interface BadgeProps extends React.HTMLAttributes<HTMLDivElement>, VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
