import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  // Pill do DS Viver de IA: raio 999, 13px/500, press de 110ms (resposta no pointer-down), foco em anel navy 15%.
  "ds-btn inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-[0.8125rem] font-medium tracking-[-0.008em] transition-[background-color,color,box-shadow,border-color,transform,filter] [transition-duration:var(--via-dur)] ease-snap active:scale-[0.985] active:[transition-duration:var(--via-dur-press)] focus-visible:outline-none focus-visible:shadow-[var(--via-shadow-focus)] disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "ds-btn--primary bg-[linear-gradient(180deg,var(--via-navy),var(--via-navy-deep))] text-[var(--via-white)] shadow-[inset_0_1px_0_rgba(255,255,255,0.15),0_10px_22px_-10px_var(--via-shadow-ink-60)] hover:-translate-y-px hover:brightness-[1.06] hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_14px_28px_-8px_var(--via-shadow-ink-60),0_4px_12px_-4px_var(--via-shadow-ink-30)] dark:bg-none dark:bg-primary dark:text-primary-foreground",
        destructive: "ds-btn--destructive bg-[var(--via-coral)] text-[var(--via-white)] hover:bg-[var(--via-coral-deep)]",
        outline: "ds-btn--outline border border-[var(--via-border)] bg-transparent text-[var(--via-text-primary)] hover:bg-[var(--via-navy-06)] hover:border-[var(--via-navy-20)]",
        secondary: "ds-btn--secondary bg-[var(--via-gray-100)] text-[var(--via-text-primary)] hover:bg-[var(--via-navy-06)]",
        ghost: "ds-btn--ghost text-[var(--via-text-body)] hover:bg-[var(--via-navy-06)] hover:text-[var(--via-text-primary)]",
        link: "ds-btn--link text-[var(--via-text-primary)] underline-offset-4 hover:underline",
      },
      size: {
        default: "ds-btn--md h-9 px-[18px] py-2",
        sm: "ds-btn--sm h-8 px-4",
        lg: "ds-btn--lg h-11 px-7 text-sm",
        icon: "ds-btn--icon h-9 w-9 px-0",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />;
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
