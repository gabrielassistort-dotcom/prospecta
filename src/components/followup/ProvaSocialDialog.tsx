import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import type { CadenceTemplate } from "./cadenceTemplates";

interface Props {
  template: CadenceTemplate | null;
  pending: boolean;
  onCancel: () => void;
  onConfirm: (template: CadenceTemplate, provaSocial: string) => void;
}

// Pergunta a prova social antes de criar a cadência de um modelo que usa {{prova_social}}.
export default function ProvaSocialDialog({ template, pending, onCancel, onConfirm }: Props) {
  const [provaSocial, setProvaSocial] = useState("");

  const close = () => { setProvaSocial(""); onCancel(); };

  return (
    <Dialog open={!!template} onOpenChange={(open) => { if (!open) close(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{template?.name}</DialogTitle>
          <DialogDescription>
            A primeira mensagem é escrita pela IA para cada lead, a partir do resumo da empresa e do gatilho que trouxe o lead.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="prova-social">Prova social (opcional)</Label>
          <Textarea
            id="prova-social"
            value={provaSocial}
            onChange={(e) => setProvaSocial(e.target.value)}
            maxLength={300}
            rows={3}
            placeholder="Ex.: A Clínica Sorriso, de Campinas, agenda pelo WhatsApp com a gente desde março."
          />
          <p className="text-[12px] text-muted-foreground">
            Só um caso real que você pode citar. Ele entra onde o modelo tem {"{{prova_social}}"}; em branco, essa frase sai da mensagem.
          </p>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={close}>Cancelar</Button>
          <Button onClick={() => { if (template) { onConfirm(template, provaSocial); setProvaSocial(""); } }} disabled={pending}>
            Criar rascunho
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
