import * as React from "react";

import { cn } from "@/lib/utils";

export type TextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement>;

const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(({ className, ...props }, ref) => {
  return (
    <textarea
      className={cn(
        "ds-field flex min-h-[80px] w-full rounded-[var(--via-radius-md)] border border-[var(--via-border)] bg-[var(--via-surface)] transition-[border-color,box-shadow] [transition-duration:var(--via-dur)] ease-snap hover:border-[var(--via-navy-20)] px-3 py-2 text-sm placeholder:text-[var(--via-text-soft)] focus-visible:outline-none focus-visible:border-[var(--via-navy-40)] focus-visible:shadow-[var(--via-shadow-focus)] focus-visible:ring-0 focus-visible:ring-offset-0 disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      ref={ref}
      {...props}
    />
  );
});
Textarea.displayName = "Textarea";

export { Textarea };
