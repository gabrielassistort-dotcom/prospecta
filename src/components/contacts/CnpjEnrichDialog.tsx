import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Building2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { toastErro } from "@/lib/erros";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";

type RowStatus = "ok" | "nao_encontrado" | "erro" | "limitado" | "invalido";
interface Row { cnpj: string; status: RowStatus; name?: string; contacts: number; created?: boolean }
interface Result { ok: boolean; message?: string; rows?: Row[]; summary?: Record<RowStatus, number>; truncated?: number }

const STATUS: Record<RowStatus, { label: string; className: string }> = {
  ok: { label: "ok", className: "pill pill--success" },
  nao_encontrado: { label: "não encontrado", className: "pill pill--soft text-muted-foreground" },
  erro: { label: "erro", className: "pill pill--danger" },
  limitado: { label: "limite da Receita, tente depois", className: "pill pill--soft text-muted-foreground" },
  invalido: { label: "CNPJ inválido", className: "pill pill--danger" },
};

const maskCnpj = (d: string) => d.length === 14 ? d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5") : d;

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  listId: string;
  /** Contatos selecionados; vazio = a lista inteira. */
  selectedIds: string[];
}

// "Completar por CNPJ": razão social, CNAE, porte, situação e sócios pela BrasilAPI, sem chave paga.
export default function CnpjEnrichDialog({ open, onOpenChange, listId, selectedIds }: Props) {
  const queryClient = useQueryClient();
  const [text, setText] = useState("");
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  const run = async () => {
    setRunning(true);
    setResult(null);
    try {
      const cnpjs = text.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean);
      const { data, error } = await supabase.functions.invoke("cnpj-enrich", {
        body: { list_id: listId, contact_ids: selectedIds, cnpjs },
      });
      if (error) throw new Error(error.message);
      const res = data as Result;
      if (!res?.ok) throw new Error(res?.message || "Falha ao consultar a Receita.");
      setResult(res);
      const s = res.summary;
      toast.success(`${s?.ok ?? 0} empresa${(s?.ok ?? 0) === 1 ? "" : "s"} completada${(s?.ok ?? 0) === 1 ? "" : "s"}.`);
      queryClient.invalidateQueries({ queryKey: ["contacts"] });
    } catch (e) {
      toastErro("completar por CNPJ", e);
    } finally {
      setRunning(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!running) { onOpenChange(o); if (!o) setResult(null); } }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Building2 className="h-4 w-4" /> Completar por CNPJ</DialogTitle>
          <DialogDescription>
            Dados públicos da Receita pela BrasilAPI, grátis: razão social, CNAE, porte, situação cadastral e sócios. Empresa baixada ou inapta fica fora de todo envio.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <Label htmlFor="cnpjs">CNPJs, um por linha (opcional)</Label>
          <Textarea id="cnpjs" value={text} onChange={(e) => setText(e.target.value)} rows={5} placeholder={"12.345.678/0001-90\n98765432000110"} className="font-mono text-sm" />
          <p className="text-xs text-muted-foreground">
            Em branco, usa os CNPJs já achados nos sites {selectedIds.length ? `dos ${selectedIds.length} contatos selecionados` : "dos contatos desta lista"}. CNPJ colado sem contato vira um contato da empresa na lista. Até 100 por vez.
          </p>
        </div>

        {result?.rows && result.rows.length > 0 && (
          <div className="max-h-64 overflow-y-auto rounded-xl border border-[var(--via-navy-08)]">
            <table className="w-full text-sm">
              <tbody>
                {result.rows.map((r) => (
                  <tr key={r.cnpj} className="border-b border-[var(--via-navy-06)] last:border-0">
                    <td className="px-3 py-2 font-mono text-xs tabular-nums text-muted-foreground">{maskCnpj(r.cnpj)}</td>
                    <td className="px-3 py-2 text-foreground">{r.name || "-"}{r.created ? <span className="ml-2 font-mono text-[10px] text-[var(--via-ink-3)]">novo contato</span> : null}</td>
                    <td className="px-3 py-2 text-right"><span className={STATUS[r.status].className}>{STATUS[r.status].label}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {result?.truncated ? <p className="text-xs text-muted-foreground">Ficaram {result.truncated} para a próxima rodada (teto de 100 por vez).</p> : null}
        {result && result.rows?.length === 0 && <p className="text-sm text-muted-foreground">Nenhum CNPJ para consultar: nem colado, nem achado nos contatos.</p>}

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={running}>Fechar</Button>
          <Button onClick={run} disabled={running} className="gap-2">
            {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Building2 className="h-4 w-4" />}
            {running ? "Consultando a Receita..." : "Completar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
