import React, { useMemo, useState, useEffect } from 'react';
import { ArrowLeft, Pause, Play, XCircle, CheckCircle, Clock, Send, Rocket, AlertCircle, RotateCcw, Volume2 } from 'lucide-react';
import { BroadcastCampaign, BroadcastRecipient, useBroadcasts } from '@/hooks/useBroadcasts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import WhatsAppPhonePreview from '@/components/messages/WhatsAppPhonePreview';
import CampaignDispatchSettings from '@/components/broadcasts/CampaignDispatchSettings';
import { resolveSpintaxByIndices } from '@/lib/spintax';
import { skipReasonLabel } from "@/components/mensagens/sendCompliance";
import { explicarErro } from "@/lib/erros";

const statusConfig: Record<string, { label: string; color: string; icon: React.ElementType }> = {
  draft: { label: 'Rascunho', color: 'text-muted-foreground', icon: Clock },
  processing: { label: 'Enviando', color: 'text-foreground', icon: Send },
  paused: { label: 'Pausada', color: 'text-muted-foreground', icon: Pause },
  completed: { label: 'Concluída', color: 'text-success', icon: CheckCircle },
  failed: { label: 'Cancelada', color: 'text-destructive', icon: XCircle },
};

const recipientStatusConfig: Record<string, { label: string; color: string; icon: React.ElementType }> = {
  pending: { label: 'pendente', color: 'bg-[var(--via-navy-04)] text-muted-foreground border border-[var(--via-navy-08)]', icon: Clock },
  sent: { label: 'enviado', color: 'bg-success/10 text-success border border-success/20', icon: CheckCircle },
  failed: { label: 'falhou', color: 'bg-destructive/5 text-destructive border border-destructive/20', icon: XCircle },
  skipped: { label: 'ignorado', color: 'bg-[var(--via-navy-08)] text-foreground border border-[var(--via-navy-12)]', icon: AlertCircle },
};

function resolveRecipientMessage(template: string, recipient: BroadcastRecipient): string {
  const indices = recipient.variation_indices;
  const variables = (recipient.variables || {}) as Record<string, unknown>;
  let resolved = template;
  if (indices && indices.length > 0) {
    resolved = resolveSpintaxByIndices(template, indices);
  }
  return resolved.replace(/\{\{(\w+)\}\}/g, (match, key) => {
    const value = variables[key];
    return value !== undefined && value !== null ? String(value) : match;
  });
}

const RecipientRow: React.FC<{
  recipient: BroadcastRecipient;
  isSelected: boolean;
  onSelect: () => void;
}> = ({ recipient, isSelected, onSelect }) => {
  const rs = recipientStatusConfig[recipient.status] || recipientStatusConfig.pending;
  const StatusIcon = rs.icon;
  const hasVariation = recipient.variation_indices?.length > 0;
  const variables = (recipient.variables || {}) as Record<string, unknown>;
  const hasAudio = !!recipient.sent_media_url;

  return (
    <div
      data-selected={isSelected}
      className="row-wash flex items-center gap-3 px-4 md:px-6 py-3 cursor-pointer border-b border-[var(--via-navy-06)] last:border-b-0"
      onClick={onSelect}
    >
      <StatusIcon className={`w-4 h-4 shrink-0 ${rs.color.includes('success') ? 'text-success' : rs.color.includes('destructive') ? 'text-destructive' : 'text-muted-foreground'}`} />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <p className="text-sm font-medium font-mono tabular-nums text-foreground">{recipient.phone_number}</p>
          {hasVariation && (
            <span className="badge-status bg-[var(--via-navy-06)] font-mono text-foreground">
              V{recipient.variation_indices.map((v: number) => v + 1).join('·')}
            </span>
          )}
          {hasAudio && (
            <Volume2 className="w-3 h-3 text-muted-foreground" aria-label="Com áudio" />
          )}
        </div>
        {Object.keys(variables).length > 0 && (
          <div className="flex flex-wrap gap-1 mt-0.5">
            {Object.entries(variables).slice(0, 3).map(([k, v]) => (
              <span key={k} className="badge-status bg-[var(--via-navy-04)] text-muted-foreground">
                {k}: {String(v).slice(0, 20)}
              </span>
            ))}
            {Object.keys(variables).length > 3 && (
              <span className="badge-status bg-[var(--via-navy-04)] text-muted-foreground">
                +{Object.keys(variables).length - 3}
              </span>
            )}
          </div>
        )}
        {recipient.skipped_reason && (
          <p className="text-[11px] text-muted-foreground mt-0.5 truncate" title={recipient.error_message || undefined}>
            {skipReasonLabel(recipient.skipped_reason)}
          </p>
        )}
        {recipient.error_message && !recipient.skipped_reason && (
          <p className="text-[10px] text-destructive mt-0.5 truncate" title={recipient.error_message}>{explicarErro(recipient.error_message, "Não foi entregue. Confira o número e tente de novo.")}</p>
        )}
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {recipient.sent_at && (
          <span className="font-mono text-[10px] tabular-nums text-[var(--via-ink-3)] hidden sm:block">
            {new Date(recipient.sent_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
          </span>
        )}
        <span className={`badge-status ${rs.color}`}>{rs.label}</span>
      </div>
    </div>
  );
};

const CampaignDetails: React.FC<{ campaign: BroadcastCampaign; onBack: () => void }> = ({ campaign: initialCampaign, onBack }) => {
  const { pauseCampaign, resumeCampaign, cancelCampaign, startCampaign, resetCampaign } = useBroadcasts();
  const queryClient = useQueryClient();
  const [selectedRecipientId, setSelectedRecipientId] = useState<string | null>(null);
  const [headerFieldKey, setHeaderFieldKey] = useState<string>('phone_number');

  const { data: liveCampaign } = useQuery({
    queryKey: ['broadcast-campaign', initialCampaign.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('broadcast_campaigns').select('*').eq('id', initialCampaign.id).single();
      if (error) throw error;
      return data as unknown as BroadcastCampaign;
    },
    initialData: initialCampaign,
  });

  const campaign = liveCampaign ?? initialCampaign;

  useEffect(() => {
    const channel = supabase
      .channel(`campaign-detail-${initialCampaign.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'broadcast_campaigns', filter: `id=eq.${initialCampaign.id}` }, () => {
        queryClient.invalidateQueries({ queryKey: ['broadcast-campaign', initialCampaign.id] });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [initialCampaign.id, queryClient]);

  const { data: recipients = [] } = useQuery({
    queryKey: ['broadcast-recipients', campaign.id],
    queryFn: async () => {
      const { data, error } = await supabase.from('broadcast_recipients').select('*').eq('campaign_id', campaign.id).order('created_at', { ascending: true });
      if (error) throw error;
      return data as unknown as BroadcastRecipient[];
    },
  });

  useEffect(() => {
    const channel = supabase
      .channel(`recipients-${campaign.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'broadcast_recipients', filter: `campaign_id=eq.${campaign.id}` }, () => {
        queryClient.invalidateQueries({ queryKey: ['broadcast-recipients', campaign.id] });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [campaign.id, queryClient]);

  const progress = campaign.total_recipients > 0 ? Math.round(((campaign.sent_count + campaign.failed_count) / campaign.total_recipients) * 100) : 0;
  const status = statusConfig[campaign.status] || statusConfig.draft;
  const StatusIcon = status.icon;

  const selectedRecipient = useMemo(() => {
    if (!selectedRecipientId) return null;
    return recipients.find(r => r.id === selectedRecipientId) ?? null;
  }, [recipients, selectedRecipientId]);

  // Preview content: selected recipient's resolved message or template
  const previewContent = useMemo(() => {
    if (!selectedRecipient) return campaign.message_template;
    return resolveRecipientMessage(campaign.message_template, selectedRecipient);
  }, [campaign.message_template, selectedRecipient]);

  const previewVarValues = useMemo(() => {
    if (!selectedRecipient) {
      if (recipients.length === 0) return {};
      const firstVars = (recipients[0].variables || {}) as Record<string, unknown>;
      const result: Record<string, string> = {};
      for (const [k, v] of Object.entries(firstVars)) result[k] = String(v ?? '');
      return result;
    }
    return {}; // Variables are already resolved in previewContent
  }, [recipients, selectedRecipient]);

  // Determine the media URL for the preview: use recipient's sent_media_url if available
  const previewMediaUrl = useMemo(() => {
    if (selectedRecipient) {
      return selectedRecipient.sent_media_url || campaign.media_url || undefined;
    }
    return campaign.media_url || undefined;
  }, [selectedRecipient, campaign.media_url]);

  const sentAudioUrl = useMemo(() => {
    if (!selectedRecipient) return null;
    return selectedRecipient.sent_media_url;
  }, [selectedRecipient]);

  // Build header fields from selected recipient's variables + phone
  const headerFields = useMemo(() => {
    if (!selectedRecipient) return [];
    const variables = (selectedRecipient.variables || {}) as Record<string, unknown>;
    const fields: Array<{ key: string; label: string; value: string }> = [
      { key: 'phone_number', label: 'Telefone', value: selectedRecipient.phone_number },
    ];
    for (const [k, v] of Object.entries(variables)) {
      fields.push({ key: k, label: k, value: String(v ?? '') });
    }
    return fields;
  }, [selectedRecipient]);

  const headerLabel = useMemo(() => {
    if (!selectedRecipient) return 'Empresa';
    if (headerFieldKey === 'phone_number') return selectedRecipient.phone_number;
    const variables = (selectedRecipient.variables || {}) as Record<string, unknown>;
    return String(variables[headerFieldKey] ?? selectedRecipient.phone_number);
  }, [selectedRecipient, headerFieldKey]);

  const statusCounts = useMemo(() => {
    const counts = { sent: 0, failed: 0, pending: 0, skipped: 0 };
    recipients.forEach(r => {
      if (r.status === 'sent') counts.sent++;
      else if (r.status === 'failed') counts.failed++;
      else if (r.status === 'skipped') counts.skipped++;
      else counts.pending++;
    });
    return counts;
  }, [recipients]);

  // Barrados por motivo (skipped_reason do servidor), do mais comum para o menos.
  const skippedByReason = useMemo(() => {
    const map = new Map<string, number>();
    recipients.forEach(r => {
      if (r.status === 'skipped') map.set(r.skipped_reason || 'outro', (map.get(r.skipped_reason || 'outro') || 0) + 1);
    });
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [recipients]);

  const [filterStatus, setFilterStatus] = useState<string>('all');
  const filteredRecipients = useMemo(() => {
    if (filterStatus === 'all') return recipients;
    return recipients.filter(r => r.status === filterStatus);
  }, [recipients, filterStatus]);

  return (
    <div className="flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between p-4 md:p-6 border-b border-[var(--via-navy-08)]">
        <div className="flex items-center gap-3">
          <button onClick={onBack} className="p-2 rounded-lg hover:bg-[var(--via-navy-05)] transition-colors" aria-label="Voltar">
            <ArrowLeft className="w-5 h-5 text-muted-foreground" />
          </button>
          <div>
            <h2 className="text-[22px] font-medium tracking-[-0.025em] text-foreground">{campaign.name}</h2>
            <div className="flex items-center gap-2 mt-0.5">
              <StatusIcon className={`w-3.5 h-3.5 ${status.color}`} />
              <span className={`text-xs font-medium ${status.color}`}>{status.label}</span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap justify-end">
          {campaign.status === 'draft' && (
            <button data-via-event="iniciar_campanha" onClick={() => startCampaign.mutate(campaign.id)} className="flex items-center gap-1.5 px-3.5 py-2 bg-primary text-primary-foreground rounded-full text-sm font-medium hover:bg-primary/90 transition-colors">
              <Rocket className="w-4 h-4" />Iniciar
            </button>
          )}
          {campaign.status === 'processing' && (
            <button onClick={() => pauseCampaign.mutate(campaign.id)} className="flex items-center gap-1.5 px-3.5 py-2 bg-[var(--via-navy-06)] text-foreground rounded-full text-sm font-medium hover:bg-[var(--via-navy-10)] transition-colors">
              <Pause className="w-4 h-4" />Pausar
            </button>
          )}
          {campaign.status === 'paused' && (
            <button onClick={() => resumeCampaign.mutate(campaign.id)} className="flex items-center gap-1.5 px-3.5 py-2 bg-primary text-primary-foreground rounded-full text-sm font-medium hover:bg-primary/90 transition-colors">
              <Play className="w-4 h-4" />Retomar
            </button>
          )}
          {['completed', 'failed', 'paused'].includes(campaign.status) && (
            <button onClick={() => resetCampaign.mutate(campaign.id)} className="flex items-center gap-1.5 px-3.5 py-2 border border-[var(--via-navy-14)] text-foreground rounded-full text-sm font-medium hover:bg-[var(--via-navy-04)] transition-colors">
              <RotateCcw className="w-4 h-4" />Resetar
            </button>
          )}
          {['processing', 'paused'].includes(campaign.status) && (
            <button onClick={() => cancelCampaign.mutate(campaign.id)} className="flex items-center gap-1.5 px-3.5 py-2 border border-destructive/30 text-destructive rounded-full text-sm font-medium hover:bg-destructive/5 transition-colors">
              <XCircle className="w-4 h-4" />Cancelar
            </button>
          )}
        </div>
      </div>

      {/* Content */}
      <div className="flex flex-col lg:flex-row">
        {/* Left column */}
        <div className="flex-1 min-w-0">
          {/* Progress */}
          <div className="p-4 md:p-6 border-b border-[var(--via-navy-08)] space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">Progresso</span>
              <span className="text-sm font-medium font-mono tabular-nums text-foreground">{progress}%</span>
            </div>
            <div className="w-full bg-[var(--via-navy-06)] rounded-full h-2.5 overflow-hidden">
              <div className="h-full bg-primary rounded-full transition-all duration-500" style={{ width: `${progress}%` }} />
            </div>
            <div className="grid grid-cols-4 gap-2 md:gap-3">
              <div className="p-2 md:p-3 bg-[var(--via-navy-03)] border border-[var(--via-navy-06)] rounded-xl text-center">
                <p className="text-base md:text-lg font-medium font-mono tabular-nums text-foreground">{campaign.total_recipients}</p>
                <p className="text-[10px] md:text-xs text-muted-foreground">Total</p>
              </div>
              <div className="p-2 md:p-3 bg-[var(--via-navy-03)] border border-[var(--via-navy-06)] rounded-xl text-center">
                <p className="text-base md:text-lg font-medium font-mono tabular-nums text-success">{campaign.sent_count}</p>
                <p className="text-[10px] md:text-xs text-muted-foreground">Enviados</p>
              </div>
              <div className="p-2 md:p-3 bg-[var(--via-navy-03)] border border-[var(--via-navy-06)] rounded-xl text-center">
                <p className={`text-base md:text-lg font-medium font-mono tabular-nums ${campaign.failed_count > 0 ? "text-destructive" : "text-foreground"}`}>{campaign.failed_count}</p>
                <p className="text-[10px] md:text-xs text-muted-foreground">Falhas</p>
              </div>
              <div className="p-2 md:p-3 bg-[var(--via-navy-03)] border border-[var(--via-navy-06)] rounded-xl text-center">
                <p className="text-base md:text-lg font-medium font-mono tabular-nums text-muted-foreground">{campaign.total_recipients - campaign.sent_count - campaign.failed_count}</p>
                <p className="text-[10px] md:text-xs text-muted-foreground">Pendentes</p>
              </div>
            </div>
          </div>

          <CampaignDispatchSettings campaign={campaign} />

          {/* Recipients */}
          <div>
            <div className="px-4 md:px-6 py-3 bg-[var(--via-navy-03)] border-b border-[var(--via-navy-08)] flex items-center justify-between gap-3">
              <p className="eyebrow">Destinatários <span className="tabular-nums">({filteredRecipients.length})</span></p>
              <div className="flex gap-1">
                {[
                  { key: 'all', label: 'Todos', count: recipients.length },
                  { key: 'sent', label: 'Enviados', count: statusCounts.sent },
                  { key: 'failed', label: 'Falhas', count: statusCounts.failed },
                  { key: 'pending', label: 'Pendentes', count: statusCounts.pending },
                  ...(statusCounts.skipped > 0 ? [{ key: 'skipped', label: 'Barrados', count: statusCounts.skipped }] : []),
                ].map(f => (
                  <button
                    key={f.key}
                    onClick={() => setFilterStatus(f.key)}
                    className={`text-[11px] px-2.5 py-1 rounded-full font-medium transition-colors ${
                      filterStatus === f.key ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-[var(--via-navy-06)]'
                    }`}
                  >
                    {f.label} <span className="font-mono tabular-nums">({f.count})</span>
                  </button>
                ))}
              </div>
            </div>
            {skippedByReason.length > 0 && (filterStatus === 'all' || filterStatus === 'skipped') && (
              <ul className="px-4 md:px-6 py-2.5 flex flex-wrap gap-1.5 border-b border-[var(--via-navy-08)]" aria-label="Barrados por motivo">
                {skippedByReason.map(([reason, n]) => (
                  <li key={reason} className="pill pill--soft">
                    <span className="font-mono tabular-nums">{n}</span>&nbsp;{(skipReasonLabel(reason) || reason).toLowerCase()}
                  </li>
                ))}
              </ul>
            )}
            <div>
              {filteredRecipients.map(r => (
                <RecipientRow
                  key={r.id}
                  recipient={r}
                  isSelected={selectedRecipientId === r.id}
                  onSelect={() => setSelectedRecipientId(prev => prev === r.id ? null : r.id)}
                />
              ))}
              {filteredRecipients.length === 0 && (
                <div className="p-8 text-center text-sm text-muted-foreground">
                  Nenhum destinatário neste filtro
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right column: Preview — sticky */}
        <div className="lg:w-[340px] lg:shrink-0 lg:border-l border-t lg:border-t-0 border-[var(--via-navy-08)]">
          <div className="p-4 md:p-6 lg:sticky lg:top-4 lg:self-start space-y-4">
            <WhatsAppPhonePreview
              content={selectedRecipient ? previewContent : campaign.message_template}
              messageType={campaign.message_type || 'text'}
              mediaUrl={previewMediaUrl}
              variableValues={selectedRecipient ? {} : previewVarValues}
              audioSrc={sentAudioUrl || undefined}
              headerLabel={headerLabel}
              headerFields={headerFields}
              onHeaderFieldChange={setHeaderFieldKey}
            />
          </div>
        </div>
      </div>
    </div>
  );
};

export default CampaignDetails;
