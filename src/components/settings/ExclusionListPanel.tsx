import { useEffect, useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { Building2, Loader2, Plus, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { toastErro, explicarErro } from "@/lib/erros";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  EXCLUSION_KIND_LABELS, EXCLUSION_REASONS, exclusionReasonLabel, parseDomainList, parseExclusion,
  type ExclusionKind, type ExclusionReason,
} from "@/lib/exclusionList";

type ExclusionRow = Tables<"exclusion_list">;

const PAGE_LIMIT = 500;
const KEY = ["exclusion-list"];

function useExclusionList() {
  const queryClient = useQueryClient();
  const channelId = useId().replace(/[^a-zA-Z0-9]/g, "");

  useEffect(() => {
    const channel = supabase
      .channel(`exclusion-${channelId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "exclusion_list" }, () => {
        queryClient.invalidateQueries({ queryKey: KEY });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [channelId, queryClient]);

  return useQuery({
    queryKey: KEY,
    queryFn: async (): Promise<ExclusionRow[]> => {
      const { data, error } = await supabase.from("exclusion_list").select("*").order("created_at", { ascending: false }).limit(PAGE_LIMIT);
      if (error) throw error;
      return data ?? [];
    },
  });
}

/** Configurações › Exclusão: clientes, concorrentes e parceiros que nenhuma busca traz. */
export default function ExclusionListPanel() {
  const queryClient = useQueryClient();
  const { user, isAdmin } = useAuth();
  const [kind, setKind] = useState<ExclusionKind>("domain");
  const [value, setValue] = useState("");
  const [reason, setReason] = useState<ExclusionReason>("cliente");
  const [note, setNote] = useState("");
  const [bulk, setBulk] = useState("");
  const [bulkReason, setBulkReason] = useState<ExclusionReason>("cliente");
  const [toRemove, setToRemove] = useState<ExclusionRow | null>(null);

  const listQuery = useExclusionList();
  const rows = listQuery.data ?? [];
  const parsed = value.trim() ? parseExclusion(value, kind) : null;
  const bulkParsed = bulk.trim() ? parseDomainList(bulk) : null;

  const add = useMutation({
    mutationFn: async () => {
      const p = parseExclusion(value, kind);
      if (!p.ok) throw new Error(p.error);
      const { error } = await supabase.from("exclusion_list").insert({
        kind: p.kind, value: p.value, reason, note: note.trim() || null, created_by: user?.id ?? null,
      });
      if (error) {
        if (error.code === "23505") throw new Error("Já está na lista de exclusão");
        throw error;
      }
      return p.value;
    },
    onSuccess: (v) => {
      queryClient.invalidateQueries({ queryKey: KEY });
      setValue(""); setNote("");
      toast.success(`${v} não entra mais em nenhuma busca`);
    },
    onError: (err) => toastErro("adicionar à lista de exclusão", err),
  });

  const importMany = useMutation({
    mutationFn: async () => {
      const { domains } = parseDomainList(bulk);
      if (!domains.length) throw new Error("Nenhum domínio válido no texto colado");
      const existing = new Set(rows.filter((r) => r.kind === "domain").map((r) => r.value.toLowerCase()));
      const fresh = domains.filter((d) => !existing.has(d));
      if (!fresh.length) return { added: 0, skipped: domains.length };
      const { error } = await supabase.from("exclusion_list").insert(
        fresh.map((d) => ({ kind: "domain", value: d, reason: bulkReason, note: "importado em lote", created_by: user?.id ?? null })),
      );
      if (error) {
        if (error.code === "23505") throw new Error("Algum domínio já estava na lista. Atualize a página e cole de novo.");
        throw error;
      }
      return { added: fresh.length, skipped: domains.length - fresh.length };
    },
    onSuccess: ({ added, skipped }) => {
      queryClient.invalidateQueries({ queryKey: KEY });
      setBulk("");
      toast.success(`${added} domínio${added === 1 ? "" : "s"} adicionado${added === 1 ? "" : "s"}${skipped ? `, ${skipped} já estava${skipped === 1 ? "" : "m"} na lista` : ""}`);
    },
    onError: (err) => toastErro("importar os domínios", err),
  });

  const remove = useMutation({
    mutationFn: async (row: ExclusionRow) => {
      const { error } = await supabase.from("exclusion_list").delete().eq("id", row.id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: KEY });
      setToRemove(null);
      toast.success("Removido da lista de exclusão. Buscas novas podem trazer essa empresa.");
    },
    onError: (err) => toastErro("remover da lista de exclusão", err),
  });

  return (
    <section className="space-y-5" aria-label="Lista de exclusão">
      <div>
        <p className="max-w-2xl text-[13.5px] leading-relaxed text-muted-foreground">
          Clientes, concorrentes e parceiros. Nenhuma busca nova cria lead dessas empresas, pelo domínio do site, pelo CNPJ
          ou pelo nome exato. Qualquer pessoa da equipe adiciona; só administradores removem.
        </p>
      </div>

      <form
        className="glass-card grid grid-cols-1 gap-3 p-5 md:grid-cols-[140px_1fr_160px_1fr_auto] md:items-end"
        onSubmit={(e) => { e.preventDefault(); add.mutate(); }}
      >
        <div className="space-y-1.5">
          <Label>Tipo</Label>
          <Select value={kind} onValueChange={(v) => setKind(v as ExclusionKind)}>
            <SelectTrigger aria-label="Tipo de exclusão"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="domain">Domínio</SelectItem>
              <SelectItem value="cnpj">CNPJ</SelectItem>
              <SelectItem value="name">Nome da empresa</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="exclusion-value">{kind === "domain" ? "Domínio" : kind === "cnpj" ? "CNPJ" : "Nome"}</Label>
          <Input
            id="exclusion-value"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={kind === "domain" ? "empresa.com.br" : kind === "cnpj" ? "12.345.678/0001-90" : "Nome como aparece no Google"}
            autoComplete="off"
          />
          {parsed && (
            <p className={parsed.ok ? "font-mono text-[11px] text-[var(--via-ink-3)]" : "text-[11px] text-destructive"}>
              {parsed.ok ? `vai gravar: ${parsed.value}` : parsed.error}
            </p>
          )}
        </div>
        <div className="space-y-1.5">
          <Label>Motivo</Label>
          <Select value={reason} onValueChange={(v) => setReason(v as ExclusionReason)}>
            <SelectTrigger aria-label="Motivo da exclusão"><SelectValue /></SelectTrigger>
            <SelectContent>
              {EXCLUSION_REASONS.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="exclusion-note">Nota <span className="text-xs text-muted-foreground">(opcional)</span></Label>
          <Input id="exclusion-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ex.: cliente desde 2024" maxLength={300} />
        </div>
        <Button type="submit" className="gap-2" disabled={add.isPending || !parsed?.ok}>
          {add.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Adicionar
        </Button>
      </form>

      <form
        className="rounded-[20px] border border-[var(--via-navy-08)] bg-card p-5 space-y-3"
        onSubmit={(e) => { e.preventDefault(); importMany.mutate(); }}
        aria-labelledby="exclusion-bulk-title"
      >
        <div>
          <p id="exclusion-bulk-title" className="text-[14px] font-medium tracking-[-0.012em] text-foreground">Importar vários domínios</p>
          <p className="text-[13px] text-muted-foreground">Cole a lista de clientes: um domínio por linha, ou separados por vírgula. Site completo ou e-mail também servem.</p>
        </div>
        <Textarea
          value={bulk}
          onChange={(e) => setBulk(e.target.value)}
          rows={4}
          placeholder={"acme.com.br\nhttps://www.beta.io\ncontato@gama.com"}
          aria-label="Domínios para importar"
          className="font-mono text-[12.5px]"
        />
        <div className="flex flex-wrap items-center gap-3">
          <Select value={bulkReason} onValueChange={(v) => setBulkReason(v as ExclusionReason)}>
            <SelectTrigger className="w-44" aria-label="Motivo dos domínios importados"><SelectValue /></SelectTrigger>
            <SelectContent>
              {EXCLUSION_REASONS.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}
            </SelectContent>
          </Select>
          <Button type="submit" variant="outline" className="gap-2" disabled={importMany.isPending || !bulkParsed?.domains.length}>
            {importMany.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            Importar {bulkParsed?.domains.length ? <span className="font-mono tabular-nums">{bulkParsed.domains.length}</span> : null}
          </Button>
          {bulkParsed && bulkParsed.invalid.length > 0 && (
            <p className="text-[12px] text-destructive">
              {bulkParsed.invalid.length} ignorado{bulkParsed.invalid.length === 1 ? "" : "s"}: {bulkParsed.invalid.slice(0, 3).join(", ")}{bulkParsed.invalid.length > 3 ? "..." : ""}
            </p>
          )}
        </div>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="font-mono text-[12px] tabular-nums text-[var(--via-ink-3)]">
          {rows.length >= PAGE_LIMIT ? `mostrando os ${PAGE_LIMIT} mais recentes` : `${rows.length} na lista`}
        </p>
      </div>

      {listQuery.isLoading ? (
        <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
      ) : listQuery.error ? (
        <div className="rounded-[20px] border border-destructive/20 bg-destructive/[0.06] p-6 text-center">
          <p className="text-sm text-destructive">Não deu para carregar a lista de exclusão. {explicarErro(listQuery.error)}</p>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => listQuery.refetch()}>Tentar de novo</Button>
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-[20px] border border-dashed border-[var(--via-navy-14)] p-8 text-center">
          <Building2 className="mx-auto mb-3 h-8 w-8 text-[var(--via-navy-20)]" strokeWidth={1.5} />
          <p className="text-sm text-muted-foreground">Nenhuma empresa na lista. Comece pelos seus clientes atuais.</p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-[20px] border border-[var(--via-navy-08)] bg-card">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Empresa</TableHead>
                  <TableHead>Tipo</TableHead>
                  <TableHead>Motivo</TableHead>
                  <TableHead className="hidden lg:table-cell">Nota</TableHead>
                  <TableHead>Data</TableHead>
                  {isAdmin && <TableHead className="w-10"><span className="sr-only">Remover</span></TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody className={listQuery.isFetching ? "opacity-60 transition-opacity" : undefined}>
                {rows.map((r) => (
                  <TableRow key={r.id} className="row-wash">
                    <TableCell className={r.kind === "name" ? "text-sm text-foreground" : "font-mono text-xs tabular-nums text-foreground"}>{r.value}</TableCell>
                    <TableCell><span className="pill">{EXCLUSION_KIND_LABELS[r.kind as ExclusionKind] ?? r.kind}</span></TableCell>
                    <TableCell><span className="pill pill--soft">{exclusionReasonLabel(r.reason).toLowerCase()}</span></TableCell>
                    <TableCell className="hidden max-w-[260px] truncate text-xs text-muted-foreground lg:table-cell" title={r.note ?? undefined}>{r.note || "-"}</TableCell>
                    <TableCell className="font-mono text-xs tabular-nums text-muted-foreground">{format(new Date(r.created_at), "dd/MM/yyyy")}</TableCell>
                    {isAdmin && (
                      <TableCell>
                        <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-destructive" onClick={() => setToRemove(r)} aria-label={`Remover ${r.value} da lista de exclusão`}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      <AlertDialog open={!!toRemove} onOpenChange={(open) => !open && setToRemove(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Tirar {toRemove?.value} da lista de exclusão?</AlertDialogTitle>
            <AlertDialogDescription>
              Buscas novas voltam a poder trazer leads dessa empresa. Os leads que já existem não mudam.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={remove.isPending}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); if (toRemove) remove.mutate(toRemove); }}
              disabled={remove.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {remove.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Remover
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
