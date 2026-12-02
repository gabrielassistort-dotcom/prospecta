import { ShieldCheck } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { previewBody, suggestParams, templateCategory, templateLanguage } from '@/lib/metaTemplates';

// Etapa "Mensagem" da campanha pelo número oficial (Meta): escolhe um modelo aprovado e diz de qual campo vem cada
// {{n}}. O texto é o do modelo; a Meta recusa qualquer outro no primeiro contato.
export interface ApprovedTemplate {
  id: string;
  name: string;
  language: string;
  category: string | null;
  body_text: string | null;
  variable_count: number;
}

const FIELD_LABEL: Record<string, string> = {
  nome: 'Nome', empresa: 'Empresa', cidade: 'Cidade', cargo: 'Cargo', gatilho: 'Gatilho (post ou comentário)', resumo_empresa: 'Resumo da empresa (IA)',
};

interface Props {
  templates: ApprovedTemplate[];
  selectedId: string;
  params: string[];
  fields: readonly string[];
  sample: Record<string, string>;
  onChange: (templateId: string, params: string[]) => void;
}

export default function MetaTemplateStep({ templates, selectedId, params, fields, sample, onChange }: Props) {
  const selected = templates.find((t) => t.id === selectedId);

  if (!templates.length) {
    return (
      <p className="rounded-xl border border-[var(--via-navy-08)] px-4 py-6 text-center text-sm text-muted-foreground">
        Nenhum modelo aprovado. Crie e aprove um modelo no painel da Meta (ou da Zernio) e clique em Sincronizar modelos: no menu do número oficial em Instâncias (Zernio) ou em Configurações › Integrações (Meta direto).
      </p>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
      <div className="lg:col-span-3 space-y-4">
        <div className="space-y-2">
          <label className="text-sm font-medium text-foreground">Modelo aprovado</label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto">
            {templates.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onChange(t.id, suggestParams(t.variable_count, fields))}
                className={cn(
                  'lift p-3 rounded-xl border bg-card text-left',
                  t.id === selectedId ? 'border-[var(--via-navy-30)] bg-[var(--via-navy-06)]' : 'border-[var(--via-navy-08)] hover:border-[var(--via-navy-14)]',
                )}
              >
                <p className="font-mono text-xs text-foreground truncate">{t.name}</p>
                <p className="text-[11px] text-muted-foreground">{templateCategory(t.category)} · {templateLanguage(t.language)}</p>
                {t.body_text && <p className="mt-1 text-xs text-muted-foreground line-clamp-2">{t.body_text}</p>}
              </button>
            ))}
          </div>
        </div>

        {selected && selected.variable_count > 0 && (
          <div className="space-y-2">
            <label className="text-sm font-medium text-foreground">De onde vem cada variável</label>
            <p className="text-xs text-muted-foreground">Quem não tiver o dado escolhido é pulado: a Meta não aceita variável vazia.</p>
            {Array.from({ length: selected.variable_count }, (_, i) => (
              <div key={i} className="flex items-center gap-3">
                <span className="w-12 font-mono text-xs text-muted-foreground">{`{{${i + 1}}}`}</span>
                <Select
                  value={params[i] || ''}
                  onValueChange={(v) => {
                    const next = [...params];
                    next[i] = v;
                    onChange(selected.id, next);
                  }}
                >
                  <SelectTrigger className="bg-background" aria-label={`Campo da variável ${i + 1}`}><SelectValue placeholder="Escolha o campo" /></SelectTrigger>
                  <SelectContent>
                    {fields.map((f) => <SelectItem key={f} value={f}>{FIELD_LABEL[f] ?? f}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="lg:col-span-2 space-y-2">
        <p className="flex items-center gap-1.5 text-sm font-medium text-foreground"><ShieldCheck className="w-4 h-4" /> Prévia</p>
        <div className="rounded-xl border border-[var(--via-navy-08)] bg-card p-4 text-sm text-foreground whitespace-pre-wrap min-h-24">
          {selected ? previewBody(selected.body_text, params, sample) : <span className="text-muted-foreground">Escolha um modelo.</span>}
        </div>
        <p className="text-[11px] text-muted-foreground">Enviado pelo número oficial. A Meta cobra por mensagem de modelo.</p>
      </div>
    </div>
  );
}
