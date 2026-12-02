import { BrandIcon } from "@/components/brand/brand-icon";
import { sourceBrand, sourceLabel } from "@/lib/providers";
import { cn } from "@/lib/utils";

// Nome de fonte/provedor com o logo oficial ao lado (DS Viver de IA). Fonte que não é marca (manual, import) sai só com o nome.
// O logo é decorativo: o nome acessível continua sendo o texto.
export default function SourceName({ source, size = 14, className }: { source: string; size?: number; className?: string }) {
  const marca = sourceBrand(source);
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      {marca && (
        <span aria-hidden className="inline-flex shrink-0">
          <BrandIcon id={marca} size={size} />
        </span>
      )}
      {sourceLabel(source)}
    </span>
  );
}
