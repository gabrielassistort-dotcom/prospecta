import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { X } from "lucide-react";
import { usePipelineStages, usePipelineMutations } from "@/hooks/usePipeline";
import { useContactSearch, type ContactMatch } from "@/hooks/useContacts";
import { applyContact, buildDealPayload, EMPTY_DEAL_FORM, type DealForm } from "./dealPayload";

interface CreateDealModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CreateDealModal({ open, onOpenChange }: CreateDealModalProps) {
  const { data: stages } = usePipelineStages();
  const { createDeal } = usePipelineMutations();
  const [form, setForm] = useState<DealForm>(EMPTY_DEAL_FORM);
  // Contato do negócio: escolhido pela busca; liga contact_id e company_id no insert.
  const [contact, setContact] = useState<ContactMatch | null>(null);
  const [contactSearch, setContactSearch] = useState("");
  const { data: matches = [], isFetching: searching } = useContactSearch(contact ? "" : contactSearch);

  const pickContact = (c: ContactMatch) => {
    setContact(c);
    setContactSearch("");
    setForm((f) => applyContact(f, c));
  };

  const firstStage = stages?.find(s => s.title !== "Ganho" && s.title !== "Perdido");

  const handleSubmit = async () => {
    if (!form.title.trim()) return;
    await createDeal.mutateAsync(buildDealPayload(form, contact, firstStage?.id ?? null));
    setForm(EMPTY_DEAL_FORM);
    setContact(null);
    setContactSearch("");
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Criar novo negócio</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label>Título *</Label>
              <Input placeholder="Ex: Venda Premium" aria-label="Ex: Venda Premium" value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label>Empresa</Label>
              <Input placeholder="Nome da empresa" aria-label="Nome da empresa" value={form.company} onChange={e => setForm(f => ({ ...f, company: e.target.value }))} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label>Valor (R$)</Label>
              <Input type="number" step="0.01" placeholder="0.00" aria-label="0.00" value={form.value} onChange={e => setForm(f => ({ ...f, value: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label>Prioridade</Label>
              <Select value={form.priority} onValueChange={v => setForm(f => ({ ...f, priority: v }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="low">Baixa</SelectItem>
                  <SelectItem value="medium">Média</SelectItem>
                  <SelectItem value="high">Alta</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Etapa</Label>
            <Select value={form.stage_id || firstStage?.id || ""} onValueChange={v => setForm(f => ({ ...f, stage_id: v }))}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {stages?.filter(s => s.title !== "Perdido").map(s => (
                  <SelectItem key={s.id} value={s.id}>{s.title}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="deal-contato">Contato</Label>
            {contact ? (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--via-navy-08)] bg-[var(--via-navy-03)] px-3 py-2 text-sm">
                <span className="min-w-0 truncate">
                  <span className="font-medium">{contact.name}</span>
                  <span className="text-muted-foreground">{[contact.phone, contact.company].filter(Boolean).map((v) => ` · ${v}`).join("")}</span>
                </span>
                <Button type="button" variant="ghost" size="sm" className="h-7 gap-1" onClick={() => setContact(null)} aria-label="Trocar o contato">
                  <X className="h-3.5 w-3.5" /> Trocar
                </Button>
              </div>
            ) : (
              <div className="space-y-1">
                <Input id="deal-contato" placeholder="Buscar por nome ou telefone" value={contactSearch} onChange={e => setContactSearch(e.target.value)} autoComplete="off" />
                {contactSearch.trim().length >= 2 && (
                  <ul className="max-h-40 overflow-y-auto rounded-lg border border-[var(--via-navy-08)] bg-card text-sm" aria-label="Contatos encontrados">
                    {matches.map((c) => (
                      <li key={c.id}>
                        <button type="button" onClick={() => pickContact(c)} className="w-full text-left px-3 py-1.5 hover:bg-[var(--via-navy-04)] focus-visible:bg-[var(--via-navy-04)] focus-visible:outline-none">
                          <span className="font-medium">{c.name}</span>
                          <span className="text-muted-foreground">{[c.phone, c.company].filter(Boolean).map((v) => ` · ${v}`).join("")}</span>
                        </button>
                      </li>
                    ))}
                    {!matches.length && (
                      <li className="px-3 py-1.5 text-xs text-muted-foreground">{searching ? "Buscando..." : "Nenhum contato com esse nome ou telefone. Preencha os campos abaixo."}</li>
                    )}
                  </ul>
                )}
              </div>
            )}
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label>Nome do contato</Label>
              <Input placeholder="João Silva" aria-label="João Silva" value={form.contact_name} onChange={e => setForm(f => ({ ...f, contact_name: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label>Telefone</Label>
              <Input placeholder="+55 11 99999-9999" aria-label="+55 11 99999-9999" value={form.contact_phone} onChange={e => setForm(f => ({ ...f, contact_phone: e.target.value }))} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Tags (separadas por vírgula)</Label>
            <Input placeholder="vip, enterprise" aria-label="vip, enterprise" value={form.tags} onChange={e => setForm(f => ({ ...f, tags: e.target.value }))} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button data-via-event="criar_negocio" onClick={handleSubmit} disabled={!form.title.trim() || createDeal.isPending}>
            Criar negócio
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
