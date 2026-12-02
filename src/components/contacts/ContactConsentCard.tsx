import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { ExternalLink, ShieldCheck } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { sourceLabel } from "@/lib/providers";
import {
  AUDIENCE_OPTIONS, LEGAL_BASES, blocksMassCampaign, legalBasisLabel, parseDiscoveryContext, type ContactAudience, type LegalBasis,
} from "@/lib/contactFields";
import type { Json } from "@/integrations/supabase/types";
import { useAuth } from "@/hooks/useAuth";
import { useContactActions } from "@/hooks/useContactActions";
import { OptOutButton } from "./OptOutButton";

type Props = {
  contact: {
    id: string;
    name: string;
    status: string;
    source: string;
    legal_basis?: string | null;
    consent_source?: string | null;
    audience?: string | null;
    custom_fields: Json;
  };
};

function safeDate(value: string): string {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : format(d, "dd MMM yyyy, HH:mm", { locale: ptBR });
}

/** LGPD do contato: base legal (admin edita), de onde veio o dado e o pedido de saída. */
export function ContactConsentCard({ contact }: Props) {
  const { isAdmin } = useAuth();
  const { setLegalBasis, setAudience } = useContactActions();
  const audience = contact.audience === "b2b" || contact.audience === "b2c" ? contact.audience : "";
  const massBlocked = blocksMassCampaign(audience, contact.legal_basis || "legitimo_interesse");
  const basis = contact.legal_basis || "legitimo_interesse";
  const basisHint = LEGAL_BASES.find((b) => b.value === basis)?.hint;
  const discovery = parseDiscoveryContext(contact.custom_fields);
  const origin = contact.consent_source?.trim();

  return (
    <section className="glass-card space-y-4 p-5" aria-labelledby="consent-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="consent-title" className="flex items-center gap-2 text-[14px] font-medium tracking-[-0.012em] text-foreground">
          <ShieldCheck className="h-4 w-4 text-muted-foreground" aria-hidden /> Privacidade e origem
        </h2>
        <OptOutButton contactId={contact.id} contactName={contact.name} isOptedOut={contact.status === "optout"} />
      </div>

      <dl className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div>
          <dt className="eyebrow mb-1.5">Público</dt>
          <dd>
            <Select
              value={audience || undefined}
              onValueChange={(v) => setAudience.mutate({ id: contact.id, audience: v as ContactAudience })}
              disabled={setAudience.isPending}
            >
              <SelectTrigger className="h-9 w-full max-w-[260px]" aria-label="Público do contato"><SelectValue placeholder="Não definido" /></SelectTrigger>
              <SelectContent>
                {AUDIENCE_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
              </SelectContent>
            </Select>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              {massBlocked
                ? "Pessoa física sem consentimento não entra em campanha em massa. Aborde 1 a 1, a partir do gatilho."
                : "Pessoa física (B2C) só entra em campanha em massa com base legal de consentimento."}
            </p>
          </dd>
        </div>
        <div>
          <dt className="eyebrow mb-1.5">Base legal</dt>
          <dd>
            {isAdmin ? (
              <Select
                value={basis}
                onValueChange={(v) => setLegalBasis.mutate({ id: contact.id, legalBasis: v as LegalBasis })}
                disabled={setLegalBasis.isPending}
              >
                <SelectTrigger className="h-9 w-full max-w-[260px]" aria-label="Base legal do contato"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {LEGAL_BASES.map((b) => <SelectItem key={b.value} value={b.value}>{b.label}</SelectItem>)}
                </SelectContent>
              </Select>
            ) : (
              <span className="text-[13.5px] font-medium text-foreground">{legalBasisLabel(basis)}</span>
            )}
            {basisHint && <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{basisHint}</p>}
          </dd>
        </div>
        <div>
          <dt className="eyebrow mb-1.5">Origem do dado</dt>
          <dd className="space-y-1 text-[13.5px] text-foreground">
            <p>{origin || sourceLabel(contact.source || "manual")}</p>
            {!origin && <p className="text-xs text-muted-foreground">Sem registro de consentimento; vale a fonte da busca.</p>}
          </dd>
        </div>
      </dl>

      {discovery && (
        <div className="rounded-[14px] border border-[var(--via-navy-08)] bg-[var(--via-navy-03)] p-4">
          <p className="eyebrow mb-2">Onde a pessoa apareceu</p>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            {discovery.source && <span className="pill pill--soft">{sourceLabel(discovery.source).toLowerCase()}</span>}
            {discovery.where && <span className="pill">{discovery.where.toLowerCase()}</span>}
            {discovery.at && <span className="font-mono text-[11px] tabular-nums text-[var(--via-ink-3)]">{safeDate(discovery.at)}</span>}
          </div>
          {discovery.excerpt && (
            <blockquote className="whitespace-pre-wrap break-words text-[13.5px] leading-relaxed text-muted-foreground">
              “{discovery.excerpt.length > 600 ? `${discovery.excerpt.slice(0, 600)}…` : discovery.excerpt}”
            </blockquote>
          )}
          {discovery.url && (
            <a href={discovery.url} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-foreground underline-offset-4 hover:underline">
              Abrir a publicação <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      )}
    </section>
  );
}
