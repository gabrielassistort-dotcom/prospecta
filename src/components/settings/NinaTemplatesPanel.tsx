import { useState } from "react";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useNinaWarmup, type NinaTemplate } from "@/hooks/useNinaWarmup";

type Draft = { id?: string; name: string; origin_text: string; reference_text: string };
const EMPTY: Draft = { name: "", origin_text: "", reference_text: "" };

// Modelos de aquecimento da Nina, um por segmento. O texto que o lead lê é criado e aprovado na Nina
// (WhatsApp oficial exige modelo aprovado). Daqui sai o texto de origem, que entra na 2ª variável do modelo.
export default function NinaTemplatesPanel({ canEdit }: { canEdit: boolean }) {
  const { templates, templatesLoading, saveTemplate, deleteTemplate } = useNinaWarmup();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const save = async () => {
    if (!draft) return;
    if (!draft.name.trim()) { toast.error("Dê um nome para o modelo."); return; }
    if (!draft.origin_text.trim()) { toast.error("Escreva o texto de origem: é ele que muda de um segmento para o outro."); return; }
    try { await saveTemplate.mutateAsync(draft); setDraft(null); } catch { /* aviso sai no hook */ }
  };

  const edit = (t: NinaTemplate) => setDraft({ id: t.id, name: t.name, origin_text: t.origin_text, reference_text: t.reference_text });

  return (
    <div className="space-y-3 border-t border-[var(--via-navy-08)] pt-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm font-medium text-foreground">Modelos de aquecimento</p>
          <p className="text-[13px] text-muted-foreground">
            Um por segmento. A mensagem é o template de primeiro contato escolhido na Nina (Configurações › Canais e leads › Entrada de leads),
            um só para todos os leads. O que muda por segmento é o texto de origem, que entra na 2ª variável do template.
            Escolha o modelo de cada lista ou pasta em Contatos.
          </p>
        </div>
        {canEdit && !draft && (
          <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setDraft(EMPTY)}><Plus className="h-4 w-4" /> Novo modelo</Button>
        )}
      </div>

      {draft && (
        <form className="space-y-3 rounded-xl border border-[var(--via-navy-08)] p-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <div className="space-y-1.5">
            <Label htmlFor="nina-tpl-name">Nome do modelo</Label>
            <Input id="nina-tpl-name" value={draft.name} maxLength={60} placeholder="Ex.: Hotéis e pousadas" onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="nina-tpl-origin">Texto de origem (2ª variável)</Label>
            <Input id="nina-tpl-origin" value={draft.origin_text} maxLength={80} placeholder="Ex.: o seu hotel no Booking" onChange={(e) => setDraft({ ...draft, origin_text: e.target.value })} />
            <p className="text-[13px] text-muted-foreground">É o trecho que o lead lê no lugar da 2ª variável. Até 80 caracteres.</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="nina-tpl-ref">Texto do modelo na Nina <span className="text-[13px] text-muted-foreground">(opcional, só para consulta)</span></Label>
            <Textarea id="nina-tpl-ref" rows={3} value={draft.reference_text} maxLength={1024}
              placeholder={"Ex.: Olá {{1}}, vi {{2}} e queria te mostrar como..."} onChange={(e) => setDraft({ ...draft, reference_text: e.target.value })} />
            <p className="text-[13px] text-muted-foreground">Cole aqui o texto aprovado na Nina para o time saber o que este modelo envia. Este campo não é enviado.</p>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setDraft(null)}>Cancelar</Button>
            <Button type="submit" disabled={saveTemplate.isPending} className="gap-2">
              {saveTemplate.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Salvar modelo
            </Button>
          </div>
        </form>
      )}

      {templatesLoading ? (
        <div className="flex justify-center py-2"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>
      ) : templates.length === 0 ? (
        !draft && <p className="text-sm text-muted-foreground">Nenhum modelo ainda. Sem modelo, toda lista usa o texto de origem padrão acima.</p>
      ) : (
        <ul className="divide-y divide-[var(--via-navy-06)] rounded-xl border border-[var(--via-navy-08)]">
          {templates.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
              {confirmDelete === t.id ? (
                <>
                  <span className="flex-1 text-foreground">Excluir “{t.name}”? As listas que usam voltam ao texto padrão.</span>
                  <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(null)}>Cancelar</Button>
                  <Button size="sm" variant="destructive" disabled={deleteTemplate.isPending}
                    onClick={() => deleteTemplate.mutate(t.id, { onSettled: () => setConfirmDelete(null) })}>Excluir modelo</Button>
                </>
              ) : (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-foreground">{t.name}</span>
                    <span className="block truncate text-[13px] text-muted-foreground">Origem: {t.origin_text}</span>
                  </span>
                  {canEdit && (
                    <>
                      <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Editar modelo ${t.name}`} onClick={() => edit(t)}><Pencil className="h-3.5 w-3.5" /></Button>
                      <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Excluir modelo ${t.name}`} onClick={() => setConfirmDelete(t.id)}><Trash2 className="h-3.5 w-3.5" /></Button>
                    </>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
