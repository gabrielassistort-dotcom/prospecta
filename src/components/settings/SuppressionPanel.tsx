import { useEffect, useId, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { Ban, FileUp, Loader2, Plus, Search, Trash2, Upload } from "lucide-react";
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
import { SUPPRESSION_REASONS, parseSuppressionInput, parseSuppressionList, sanitizeSearchTerm, suppressionReasonLabel } from "@/lib/contactFields";

type SuppressionRow = Tables<"suppression_list">;

const PAGE_LIMIT = 200;
const SEARCH_DEBOUNCE_MS = 300;
// Lote da consulta de quem já está na lista (vai na URL) e do insert.
const LOOKUP_CHUNK = 150;
const INSERT_CHUNK = 500;

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Quais desses valores já estão na supressão (telefone exato, e-mail sem caixa). */
async function alreadySuppressed(column: "phone" | "email", values: string[]): Promise<Set<string>> {
  const found = new Set<string>();
  for (const part of chunks(values, LOOKUP_CHUNK)) {
    const { data, error } = await supabase.from("suppression_list").select(column).in(column, part);
    if (error) throw error;
    for (const row of data ?? []) found.add(String((row as Record<string, string>)[column]).toLowerCase());
  }
  return found;
}

function useSuppressionList(search: string) {
  const queryClient = useQueryClient();
  const channelId = useId().replace(/[^a-zA-Z0-9]/g, "");

  useEffect(() => {
    const channel = supabase
      .channel(`suppression-${channelId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "suppression_list" }, () => {
        queryClient.invalidateQueries({ queryKey: ["suppression-list"] });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [channelId, queryClient]);

  return useQuery({
    queryKey: ["suppression-list", search],
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<SuppressionRow[]> => {
      let query = supabase.from("suppression_list").select("*").order("created_at", { ascending: false }).limit(PAGE_LIMIT);
      const term = sanitizeSearchTerm(search).toLowerCase();
      if (term) {
        const digits = term.replace(/\D/g, "");
        query = digits.length >= 4 && !term.includes("@")
          ? query.ilike("phone", `%${digits}%`)
          : query.ilike("email", `%${term}%`);
      }
      const { data, error } = await query;
      if (error) throw error;
      return data ?? [];
    },
  });
}

/** Configurações › Supressão: quem nunca mais recebe nada (opt-out, bounce, reclamação, bloqueio, manual). */
export default function SuppressionPanel() {
  const queryClient = useQueryClient();
  const { user, isAdmin } = useAuth();
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [entry, setEntry] = useState("");
  const [reason, setReason] = useState("manual");
  const [note, setNote] = useState("");
  const [toRemove, setToRemove] = useState<SuppressionRow | null>(null);
  const [bulk, setBulk] = useState("");
  const [bulkReason, setBulkReason] = useState("optout");
  const [bulkFile, setBulkFile] = useState<string | null>(null);

  useEffect(() => {
    const id = setTimeout(() => setSearch(searchInput), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [searchInput]);

  const listQuery = useSuppressionList(search);
  const rows = listQuery.data ?? [];

  const add = useMutation({
    mutationFn: async () => {
      const parsed = parseSuppressionInput(entry);
      if (!parsed.ok) throw new Error(parsed.error);
      const { error } = await supabase.from("suppression_list").insert({
        phone: parsed.kind === "phone" ? parsed.phone : "",
        email: parsed.kind === "email" ? parsed.email : "",
        reason,
        source: "manual",
        note: note.trim() || null,
        created_by: user?.id ?? null,
      });
      if (error) {
        if (error.code === "23505") throw new Error("Esse telefone ou e-mail já está na supressão");
        throw error;
      }
      return parsed.kind === "phone" ? parsed.phone : parsed.email;
    },
    onSuccess: (value) => {
      queryClient.invalidateQueries({ queryKey: ["suppression-list"] });
      setEntry(""); setNote("");
      toast.success(`${value} não recebe mais nenhum envio`);
    },
    onError: (err) => toastErro("adicionar à supressão", err),
  });

  const importMany = useMutation({
    mutationFn: async () => {
      const { phones, emails } = parseSuppressionList(bulk);
      if (!phones.length && !emails.length) throw new Error("Nenhum telefone ou e-mail válido na lista");
      const [knownPhones, knownEmails] = await Promise.all([alreadySuppressed("phone", phones), alreadySuppressed("email", emails)]);
      const fresh = [
        ...phones.filter((p) => !knownPhones.has(p)).map((p) => ({ phone: p, email: "" })),
        ...emails.filter((e) => !knownEmails.has(e)).map((e) => ({ phone: "", email: e })),
      ];
      const note = bulkFile ? `importado de ${bulkFile}`.slice(0, 300) : "importado em lote";
      for (const part of chunks(fresh, INSERT_CHUNK)) {
        const { error } = await supabase.from("suppression_list").insert(
          part.map((r) => ({ ...r, reason: bulkReason, source: "import", note, created_by: user?.id ?? null })),
        );
        if (error) {
          if (error.code === "23505") throw new Error("Alguém entrou na lista durante a importação. Importe de novo: quem já está é pulado.");
          throw error;
        }
      }
      return { added: fresh.length, skipped: phones.length + emails.length - fresh.length };
    },
    onSuccess: ({ added, skipped }) => {
      queryClient.invalidateQueries({ queryKey: ["suppression-list"] });
      setBulk(""); setBulkFile(null);
      toast.success(`${added} adicionado${added === 1 ? "" : "s"} à supressão${skipped ? `, ${skipped} já estava${skipped === 1 ? "" : "m"} na lista` : ""}`);
    },
    onError: (err) => toastErro("importar a lista", err),
  });

  const readFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      setBulk(await file.text());
      setBulkFile(file.name);
    } catch (err) {
      toastErro("ler o arquivo", err, "Confira se é um CSV ou TXT e tente de novo.");
    }
  };

  const remove = useMutation({
    mutationFn: async (row: SuppressionRow) => {
      const { error } = await supabase.from("suppression_list").delete().eq("id", row.id);
      if (error) throw error;
      // Tirar da supressão é desbloquear de propósito; o status (opt-out) fica para o admin revisar.
      if (row.contact_id) {
        const { error: contactError } = await supabase.from("contacts").update({ is_blacklisted: false }).eq("id", row.contact_id);
        if (contactError) throw new Error("Saiu da supressão, mas o contato continua bloqueado. Desbloqueie pela ficha do contato.");
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["suppression-list"] });
      queryClient.invalidateQueries({ queryKey: ["contacts"] });
      queryClient.invalidateQueries({ queryKey: ["contact"] });
      setToRemove(null);
      toast.success("Removido da supressão. Se o contato está como opt-out, mude o status depois de revisar.");
    },
    onError: (err) => toastErro("remover da supressão", err),
  });

  const parsedEntry = entry.trim() ? parseSuppressionInput(entry) : null;
  const bulkParsed = bulk.trim() ? parseSuppressionList(bulk) : null;
  const bulkCount = bulkParsed ? bulkParsed.phones.length + bulkParsed.emails.length : 0;

  return (
    <section className="space-y-5" aria-label="Supressão">
      <div>
        <p className="max-w-2xl text-[13.5px] leading-relaxed text-muted-foreground">
          Telefones e e-mails aqui não recebem nada: 1 a 1, campanha, follow-up nem fluxo. Quem pede para sair entra
          sozinho; use o formulário para casos que chegaram por outro canal.
        </p>
      </div>

      <form
        className="glass-card grid grid-cols-1 gap-3 p-5 md:grid-cols-[1fr_180px_1fr_auto] md:items-end"
        onSubmit={(e) => { e.preventDefault(); add.mutate(); }}
      >
        <div className="space-y-1.5">
          <Label htmlFor="suppression-entry">Telefone ou e-mail</Label>
          <Input id="suppression-entry" value={entry} onChange={(e) => setEntry(e.target.value)} placeholder="(11) 99999-0000 ou nome@empresa.com" autoComplete="off" />
          {parsedEntry && (
            <p className={parsedEntry.ok ? "font-mono text-[11px] text-[var(--via-ink-3)]" : "text-[11px] text-destructive"}>
              {parsedEntry.ok ? `vai gravar: ${parsedEntry.kind === "phone" ? parsedEntry.phone : parsedEntry.email}` : parsedEntry.error}
            </p>
          )}
        </div>
        <div className="space-y-1.5">
          <Label>Motivo</Label>
          <Select value={reason} onValueChange={setReason}>
            <SelectTrigger aria-label="Motivo da supressão"><SelectValue /></SelectTrigger>
            <SelectContent>
              {SUPPRESSION_REASONS.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="suppression-note">Observação <span className="text-xs text-muted-foreground">(opcional)</span></Label>
          <Input id="suppression-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ex.: pediu por e-mail em 21/10" maxLength={300} />
        </div>
        <Button type="submit" className="gap-2" disabled={add.isPending || !parsedEntry?.ok}>
          {add.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Adicionar
        </Button>
      </form>

      <form
        className="rounded-[20px] border border-[var(--via-navy-08)] bg-card p-5 space-y-3"
        onSubmit={(e) => { e.preventDefault(); importMany.mutate(); }}
        aria-labelledby="suppression-bulk-title"
      >
        <div>
          <p id="suppression-bulk-title" className="text-[14px] font-medium tracking-[-0.012em] text-foreground">Importar uma lista</p>
          <p className="text-[13px] text-muted-foreground">
            Envie um CSV ou cole a lista: telefones e e-mails, um por linha ou em colunas. Nome, cabeçalho e outras
            colunas são ignorados, e quem já está na supressão é pulado.
          </p>
        </div>
        <Textarea
          value={bulk}
          onChange={(e) => { setBulk(e.target.value); setBulkFile(null); }}
          rows={4}
          placeholder={"(11) 99999-0000\nnome@empresa.com\nAna;+55 21 98888-7777;ana@acme.com.br"}
          aria-label="Telefones e e-mails para importar"
          className="font-mono text-[12.5px]"
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="outline" className="gap-2" asChild>
            <label>
              <FileUp className="h-4 w-4" />
              {bulkFile ?? "Escolher CSV"}
              <input
                type="file"
                accept=".csv,.txt,text/csv,text/plain"
                className="sr-only"
                onChange={(e) => { void readFile(e.target.files?.[0]); e.target.value = ""; }}
              />
            </label>
          </Button>
          <Select value={bulkReason} onValueChange={setBulkReason}>
            <SelectTrigger className="w-44" aria-label="Motivo dos contatos importados"><SelectValue /></SelectTrigger>
            <SelectContent>
              {SUPPRESSION_REASONS.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}
            </SelectContent>
          </Select>
          <Button type="submit" className="gap-2" disabled={importMany.isPending || !bulkCount}>
            {importMany.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            Importar {bulkCount ? <span className="font-mono tabular-nums">{bulkCount}</span> : null}
          </Button>
          {bulkParsed && bulkParsed.invalid.length > 0 && (
            <p className="text-[12px] text-destructive">
              {bulkParsed.invalid.length} ignorado{bulkParsed.invalid.length === 1 ? "" : "s"}: {bulkParsed.invalid.slice(0, 3).join(", ")}{bulkParsed.invalid.length > 3 ? "..." : ""}
            </p>
          )}
        </div>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:w-80">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={searchInput} onChange={(e) => setSearchInput(e.target.value)} placeholder="Buscar por telefone ou e-mail..." aria-label="Buscar na supressão" className="bg-card pl-10" />
        </div>
        <p className="font-mono text-[12px] tabular-nums text-[var(--via-ink-3)]">
          {rows.length >= PAGE_LIMIT ? `mostrando os ${PAGE_LIMIT} mais recentes` : `${rows.length} na lista`}
        </p>
      </div>

      {listQuery.isLoading ? (
        <div className="space-y-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
      ) : listQuery.error ? (
        <div className="rounded-[20px] border border-destructive/20 bg-destructive/[0.06] p-6 text-center">
          <p className="text-sm text-destructive">Não deu para carregar a supressão. {explicarErro(listQuery.error)}</p>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => listQuery.refetch()}>Tentar de novo</Button>
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-[20px] border border-dashed border-[var(--via-navy-14)] p-8 text-center">
          <Ban className="mx-auto mb-3 h-8 w-8 text-[var(--via-navy-20)]" strokeWidth={1.5} />
          <p className="text-sm text-muted-foreground">{search ? "Nada com essa busca na supressão." : "Ninguém na supressão ainda."}</p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-[20px] border border-[var(--via-navy-08)] bg-card">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Telefone ou e-mail</TableHead>
                  <TableHead>Motivo</TableHead>
                  <TableHead className="hidden md:table-cell">Origem</TableHead>
                  <TableHead className="hidden lg:table-cell">Observação</TableHead>
                  <TableHead>Data</TableHead>
                  {isAdmin && <TableHead className="w-10"><span className="sr-only">Remover</span></TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody className={listQuery.isFetching ? "opacity-60 transition-opacity" : undefined}>
                {rows.map((r) => (
                  <TableRow key={r.id} className="row-wash">
                    <TableCell className="font-mono text-xs tabular-nums text-foreground">{r.phone || r.email}</TableCell>
                    <TableCell><span className={r.reason === "optout" || r.reason === "complaint" ? "pill pill--danger" : "pill"}>{suppressionReasonLabel(r.reason)}</span></TableCell>
                    <TableCell className="hidden text-xs text-muted-foreground md:table-cell">{r.source}</TableCell>
                    <TableCell className="hidden max-w-[260px] truncate text-xs text-muted-foreground lg:table-cell" title={r.note ?? undefined}>{r.note || "-"}</TableCell>
                    <TableCell className="font-mono text-xs tabular-nums text-muted-foreground">{format(new Date(r.created_at), "dd/MM/yyyy HH:mm")}</TableCell>
                    {isAdmin && (
                      <TableCell>
                        <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-destructive" onClick={() => setToRemove(r)} aria-label={`Remover ${r.phone || r.email} da supressão`}>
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
            <AlertDialogTitle>Tirar {toRemove?.phone || toRemove?.email} da supressão?</AlertDialogTitle>
            <AlertDialogDescription>
              {toRemove?.reason === "optout"
                ? "Essa pessoa pediu para sair. Só remova se ela pediu para voltar, e guarde o registro desse pedido."
                : "Os envios voltam a chegar nesse contato."}{" "}
              O contato deixa de estar bloqueado, mas o status continua como está; mude à mão depois de revisar.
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
