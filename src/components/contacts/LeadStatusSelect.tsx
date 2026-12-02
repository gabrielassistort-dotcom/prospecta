import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { SELECTABLE_LEAD_STATUSES, isSelectableStatus, statusDot, statusLabel } from "@/lib/contactFields";

type Props = {
  value: string;
  onChange: (status: string) => void;
  disabled?: boolean;
  className?: string;
  placeholder?: string;
};

/**
 * Seletor do status do lead. Opt-out aparece quando é o atual, mas não é oferecido:
 * ele só entra pela ação "Marcar opt-out" (suppress_contact), que também tira o contato de todo envio.
 */
export function LeadStatusSelect({ value, onChange, disabled, className, placeholder = "Status" }: Props) {
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger className={cn("h-8 w-36 text-xs", className)} aria-label="Status do lead">
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {value && !isSelectableStatus(value) && (
          <SelectItem value={value} disabled>
            <span className="flex items-center gap-2">
              <span className={cn("h-2 w-2 rounded-full", statusDot(value))} />
              {statusLabel(value)}
            </span>
          </SelectItem>
        )}
        {SELECTABLE_LEAD_STATUSES.map((s) => (
          <SelectItem key={s.value} value={s.value}>
            <span className="flex items-center gap-2">
              <span className={cn("h-2 w-2 rounded-full", s.dot)} />
              {s.label}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
