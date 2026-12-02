import * as React from "react";

import { cn } from "@/lib/utils";

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          "ds-field flex h-9 w-full rounded-[var(--via-radius-md)] border border-[var(--via-border)] bg-[var(--via-surface)] transition-[border-color,box-shadow] [transition-duration:var(--via-dur)] ease-snap hover:border-[var(--via-navy-20)] px-3 py-1.5 text-base file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-[var(--via-text-soft)] focus-visible:outline-none focus-visible:border-[var(--via-navy-40)] focus-visible:shadow-[var(--via-shadow-focus)] focus-visible:ring-0 focus-visible:ring-offset-0 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
          className,
        )}
        ref={ref}
        {...props}
      />
    );
  },
);
Input.displayName = "Input";

export { Input };
