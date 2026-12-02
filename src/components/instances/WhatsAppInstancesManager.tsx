import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { Plus, RefreshCw, WifiOff, QrCode, Trash2, Star, MoreVertical, Smartphone, Webhook, Settings2, PhoneOff, Users, Radio, BookOpen, Power, Gauge, TrendingUp, Unplug, PlugZap, LayoutTemplate, Activity } from 'lucide-react';
import { BrandIcon, BrandTile } from '@/components/brand/brand-icon';
import { useWhatsAppInstances, WhatsAppInstance, isOfficialProvider } from '@/hooks/useWhatsAppInstances';
import { AddInstanceDialog } from './AddInstanceDialog';
import { ZernioConnectDialog } from './ZernioConnectDialog';
import { CONNECT_PARAMS, connectRedirectUrl, parseConnectReturn, qualityLabel, zernioAction } from '@/lib/zernio';
import { Badge } from "@/components/ui/badge";
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { useInstanceSendStatus } from './useInstanceSendStatus';
import { InstancePauseNotice } from './InstancePauseNotice';
import { DAILY_CAP_MAX, DAILY_CAP_MIN, clampDailyCap, warmupCap, warmupWeek } from './sendStatus';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from '@/components/ui/dialog';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from "@/hooks/useAuth";
import { toast } from 'sonner';
import { toastErro } from '@/lib/erros';
import { Loader2, CheckCircle } from 'lucide-react';
import PageHeader from "@/components/layout/PageHeader";

const providerLabels: Record<string, string> = {
  official: 'API Oficial (Meta)',
  evolution_self_hosted: 'Evolution Self-Hosted',
  evolution_cloud: 'Evolution Cloud',
  zernio: 'API oficial (Meta via Zernio)',
};

// Logo da marca que conecta o número (DS Viver de IA: conta conectada sempre com o logo oficial)
const providerBrand: Record<string, string> = {
  official: 'meta_official',
  evolution_self_hosted: 'evolution',
  evolution_cloud: 'evolution',
  zernio: 'zernio',
};

// Colunas de limite (migration de eficácia); o tipo do hook ainda não as lista.
type InstanceLimits = { daily_cap?: number; warmup_enabled?: boolean; warmup_started_at?: string };
const limitsOf = (i: WhatsAppInstance) => i as WhatsAppInstance & InstanceLimits;
const DEFAULT_DAILY_CAP = 80;

interface InstanceSettings {
  daily_cap: number;
  warmup_enabled: boolean;
  reply_to_groups: boolean;
  reject_call: boolean;
  msg_call: string;
  always_online: boolean;
  read_messages: boolean;
  webhook_enabled: boolean;
}

export function WhatsAppInstancesManager() {
  const { instances, isLoading, refetch, deleteInstance, setDefaultInstance } = useWhatsAppInstances();
  // Teto diário, aquecimento, padrão e remoção: só admin grava em whatsapp_instances (R4).
  const { isAdmin } = useAuth();
  const queryClient = useQueryClient();
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [isZernioOpen, setIsZernioOpen] = useState(false);
  // Instância da Zernio com ação em andamento (status, desconectar, reconectar, modelos).
  const [zernioBusy, setZernioBusy] = useState<string | null>(null);
  const [disconnectDialogInstance, setDisconnectDialogInstance] = useState<WhatsAppInstance | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const [deleteDialogInstance, setDeleteDialogInstance] = useState<WhatsAppInstance | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [viewQrInstance, setViewQrInstance] = useState<WhatsAppInstance | null>(null);
  const [qrCode, setQrCode] = useState<string | null>(null);
  const [qrLoading, setQrLoading] = useState(false);
  const [qrConnected, setQrConnected] = useState(false);
  const qrPollingRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [reconfiguringWebhook, setReconfiguringWebhook] = useState<string | null>(null);
  const { data: sendStatus } = useInstanceSendStatus(instances.map((i) => i.id));

  // Settings modal state
  const [settingsInstance, setSettingsInstance] = useState<WhatsAppInstance | null>(null);
  const [settingsValues, setSettingsValues] = useState<InstanceSettings>({
    daily_cap: DEFAULT_DAILY_CAP,
    warmup_enabled: true,
    reply_to_groups: false,
    reject_call: false,
    msg_call: '',
    always_online: false,
    read_messages: false,
    webhook_enabled: true,
  });
  const [isSavingSettings, setIsSavingSettings] = useState(false);

  const stopQrPolling = useCallback(() => {
    if (qrPollingRef.current) { clearInterval(qrPollingRef.current); qrPollingRef.current = null; }
  }, []);

  const fetchQrCode = useCallback(async (instanceId: string) => {
    try {
      const { data, error } = await supabase.functions.invoke('get-evolution-qrcode', { body: { instance_id: instanceId } });
      if (error) throw error;
      if (data?.connected) { setQrConnected(true); setQrCode(null); stopQrPolling(); await refetch(); }
      else if (data?.qr_code) setQrCode(data.qr_code);
    } catch (err) { console.warn('[QR polling] error:', err); }
  }, [refetch, stopQrPolling]);

  const openQrModal = useCallback(async (instance: WhatsAppInstance) => {
    setViewQrInstance(instance); setQrCode(null); setQrConnected(false); setQrLoading(true); stopQrPolling();
    await fetchQrCode(instance.id); setQrLoading(false);
    qrPollingRef.current = setInterval(() => fetchQrCode(instance.id), 20000);
  }, [fetchQrCode, stopQrPolling]);

  const closeQrModal = useCallback(() => { stopQrPolling(); setViewQrInstance(null); setQrCode(null); setQrConnected(false); }, [stopQrPolling]);

  useEffect(() => { return () => stopQrPolling(); }, [stopQrPolling]);

  // Volta do cadastro incorporado da Meta (Zernio): ?connected=whatsapp&accountId=... registra o número aqui;
  // ?error=...&platform=whatsapp mostra o motivo. Os parâmetros saem da URL para não repetir ao recarregar.
  const connectHandled = useRef(false);
  useEffect(() => {
    const back = parseConnectReturn(searchParams);
    if (!back || connectHandled.current) return;
    connectHandled.current = true;
    const cleaned = new URLSearchParams(searchParams);
    for (const k of CONNECT_PARAMS) cleaned.delete(k);
    setSearchParams(cleaned, { replace: true });
    if (back.ok === false) { toastErro('conectar o WhatsApp oficial', back.message, back.message); setIsZernioOpen(true); return; }
    (async () => {
      const res = await zernioAction<{ ok: true; message: string }>('register', { account_id: back.accountId, profile_id: back.profileId ?? undefined });
      if (res.ok === false) { toastErro('registrar o número da Zernio', res.message, res.message); return; }
      toast.success(res.message);
      await queryClient.invalidateQueries({ queryKey: ['whatsapp-instances'] });
    })();
  }, [searchParams, setSearchParams, queryClient]);

  // Ações do número oficial pela Zernio (menu da instância).
  const zernioRun = async (instance: WhatsAppInstance, action: 'status' | 'disconnect' | 'sync_templates') => {
    setZernioBusy(instance.id);
    try {
      const res = await zernioAction<{ ok: boolean; message?: string }>(action, { instance_id: instance.id });
      if (res.ok === false) { toastErro(action === 'status' ? 'conferir o número' : action === 'disconnect' ? 'desconectar o número' : 'sincronizar os modelos', res.message, res.message); }
      else toast.success(res.message ?? 'Pronto.');
      await queryClient.invalidateQueries({ queryKey: ['whatsapp-instances'] });
      await queryClient.invalidateQueries({ queryKey: ['meta-templates'] });
    } finally {
      setZernioBusy(null);
    }
  };

  // Reconectar: o cadastro incorporado da Meta de novo, para o mesmo número; a volta cai nesta tela.
  const zernioReconnect = async (instance: WhatsAppInstance) => {
    setZernioBusy(instance.id);
    try {
      const res = await zernioAction<{ ok: true; auth_url: string }>('connect_url', { instance_id: instance.id, redirect_url: connectRedirectUrl() });
      if (res.ok === false) { toastErro('abrir o cadastro da Meta', res.message, res.message); return; }
      window.location.assign(res.auth_url);
    } finally {
      setZernioBusy(null);
    }
  };

  const openSettingsModal = (instance: WhatsAppInstance) => {
    const meta = (instance.metadata as Record<string, unknown>) ?? {};
    setSettingsInstance(instance);
    setSettingsValues({
      daily_cap: limitsOf(instance).daily_cap ?? DEFAULT_DAILY_CAP,
      warmup_enabled: limitsOf(instance).warmup_enabled ?? true,
      reply_to_groups: instance.reply_to_groups ?? false,
      reject_call: meta.reject_call as boolean ?? false,
      msg_call: meta.msg_call as string ?? '',
      always_online: meta.always_online as boolean ?? false,
      read_messages: meta.read_messages as boolean ?? false,
      webhook_enabled: meta.webhook_enabled !== false,
    });
  };

  const handleSaveSettings = async () => {
    if (!settingsInstance) return;
    const dailyCap = clampDailyCap(settingsValues.daily_cap);
    if (dailyCap !== settingsValues.daily_cap) {
      toast.error(`O teto diário precisa ficar entre ${DAILY_CAP_MIN} e ${DAILY_CAP_MAX}.`);
      return;
    }
    setIsSavingSettings(true);
    try {
      const groupsIgnore = !settingsValues.reply_to_groups;
      // Religar o aquecimento recomeça a rampa em 20 por dia.
      const restartWarmup = settingsValues.warmup_enabled && limitsOf(settingsInstance).warmup_enabled === false;

      // 1. Atualizar banco de dados
      const { error } = await supabase
        .from('whatsapp_instances')
        .update({
          daily_cap: dailyCap,
          warmup_enabled: settingsValues.warmup_enabled,
          ...(restartWarmup ? { warmup_started_at: new Date().toISOString() } : {}),
          reply_to_groups: settingsValues.reply_to_groups,
          metadata: {
            ...((settingsInstance.metadata as Record<string, unknown>) ?? {}),
            reject_call: settingsValues.reject_call,
            msg_call: settingsValues.msg_call,
            always_online: settingsValues.always_online,
            read_messages: settingsValues.read_messages,
            webhook_enabled: settingsValues.webhook_enabled,
          },
        })
        .eq('id', settingsInstance.id);

      if (error) throw error;

      // 2. Sincronizar com Evolution API (número oficial, direto ou pela Zernio, não tem essas opções)
      if (!isOfficialProvider(settingsInstance.provider_type)) {
        const { error: fnError } = await supabase.functions.invoke('update-evolution-settings', {
          body: {
            instance_id: settingsInstance.id,
            groups_ignore: groupsIgnore,
            reject_call: settingsValues.reject_call,
            msg_call: settingsValues.reject_call ? settingsValues.msg_call : '',
            always_online: settingsValues.always_online,
            read_messages: settingsValues.read_messages,
            webhook_enabled: settingsValues.webhook_enabled,
          },
        });
        if (fnError) {
          console.warn('[handleSaveSettings] Evolution API sync failed:', fnError);
          toast.warning('Configurações salvas, mas a Evolution não recebeu.', { description: 'Abra as configurações do número e salve de novo em instantes.' });
        }
      }

      await queryClient.invalidateQueries({ queryKey: ['whatsapp-instances'] });
      await queryClient.invalidateQueries({ queryKey: ['instance-send-status'] });
      toast.success('Configurações salvas');
      setSettingsInstance(null);
    } catch (err) {
      toastErro('salvar as configurações', err);
    } finally {
      setIsSavingSettings(false);
    }
  };

  const handleReconfigureWebhook = async (instance: WhatsAppInstance) => {
    setReconfiguringWebhook(instance.id);
    try {
      const { error: fnError } = await supabase.functions.invoke('update-evolution-settings', {
        body: {
          instance_id: instance.id,
          groups_ignore: !instance.reply_to_groups,
          webhook_enabled: true,
        },
      });
      if (fnError) throw fnError;
      toast.success(`Webhook reconfigurado para ${instance.name}`);
    } catch (err) {
      toastErro('reconfigurar o webhook', err);
    } finally {
      setReconfiguringWebhook(null);
    }
  };

  const handleRefreshStatus = async () => {
    setIsRefreshing(true);
    try {
      await supabase.functions.invoke('check-instances-status');
      await refetch();
      toast.success('Status atualizado');
    } catch (err) { toastErro('atualizar o status', err); }
    finally { setIsRefreshing(false); }
  };

  const handleDelete = async () => {
    if (deleteDialogInstance) { await deleteInstance.mutateAsync(deleteDialogInstance.id); setDeleteDialogInstance(null); }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'connected': return <span className="badge-status bg-success/10 text-success border border-success/20"><span className="pulse-dot h-1.5 w-1.5" />conectado</span>;
      case 'connecting': return <span className="badge-status bg-[var(--via-navy-04)] text-muted-foreground border border-[var(--via-navy-10)]"><RefreshCw className="w-3 h-3 animate-spin" />conectando</span>;
      case 'qr_required': return <span className="badge-status bg-[var(--via-navy-08)] text-foreground border border-[var(--via-navy-12)]"><QrCode className="w-3 h-3" />aguardando QR</span>;
      default: return <span className="badge-status bg-[var(--via-navy-04)] text-muted-foreground border border-dashed border-[var(--via-navy-14)]"><WifiOff className="w-3 h-3" />desconectado</span>;
    }
  };

  return (
    <div className="space-y-6 animate-fade-in-up">
      <PageHeader
        eyebrow="Conexões"
        title="Instâncias WhatsApp"
        description="Gerencie suas conexões via Evolution API ou pelo WhatsApp oficial (Meta via Zernio)."
        actions={
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={handleRefreshStatus} disabled={isRefreshing}>
            <RefreshCw className={`w-4 h-4 mr-2 ${isRefreshing ? 'animate-spin' : ''}`} />Atualizar status
          </Button>
          {isAdmin && (
            <Button variant="outline" size="sm" onClick={() => setIsZernioOpen(true)} className="gap-2">
              <BrandIcon id="zernio" size={14} />WhatsApp oficial
            </Button>
          )}
          <Button size="sm" onClick={() => setIsAddDialogOpen(true)}><Plus className="w-4 h-4 mr-2" />Nova instância</Button>
        </div>
        }
      />

      {isLoading ? (
        <div className="flex items-center justify-center p-8"><RefreshCw className="w-6 h-6 animate-spin text-muted-foreground" /></div>
      ) : instances.length === 0 ? (
        <div className="text-center p-8 border border-dashed border-[var(--via-navy-14)] rounded-2xl">
          <Smartphone className="w-12 h-12 mx-auto text-[var(--via-navy-20)] mb-3" strokeWidth={1.5} />
          <p className="text-muted-foreground mb-2">Nenhuma instância configurada</p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setIsAddDialogOpen(true)}><Plus className="w-4 h-4 mr-2" />Adicionar instância</Button>
            {isAdmin && <Button variant="outline" size="sm" onClick={() => setIsZernioOpen(true)} className="gap-2"><BrandIcon id="zernio" size={14} />WhatsApp oficial (Zernio)</Button>}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {instances.map((instance) => (
            <div key={instance.id} className="glass-card p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-4">
                  <BrandTile id={providerBrand[instance.provider_type] ?? 'whatsapp'} size={32} />
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-foreground">{instance.name}</span>
                      {instance.is_default && <Badge variant="secondary">padrão</Badge>}
                    </div>
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <span>{providerLabels[instance.provider_type]}</span>
                      {instance.phone_number && <><span>·</span><span className="font-mono tabular-nums">{instance.phone_number}</span></>}
                      {instance.provider_type === 'zernio' && qualityLabel(instance.metadata?.quality_rating) && <><span>·</span><span>qualidade {qualityLabel(instance.metadata?.quality_rating)}</span></>}
                    </div>
                    {instance.provider_type === 'zernio' && instance.status !== 'connected' && typeof instance.metadata?.disconnect_reason === 'string' && instance.metadata.disconnect_reason && (
                      <p className="mt-1 text-[11px] text-muted-foreground">{instance.metadata.disconnect_reason}</p>
                    )}
                    <SendUsage instance={instance} sentToday={sendStatus?.get(instance.id)?.sentToday} cap={sendStatus?.get(instance.id)?.cap} />
                    <InstancePauseNotice instanceId={instance.id} pausedUntil={instance.paused_until} pausedReason={instance.paused_reason} />
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  {getStatusBadge(instance.status)}
                  {isAdmin && <DropdownMenu>
                    <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Ações da instância"><MoreVertical className="w-4 h-4" /></Button></DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => openSettingsModal(instance)}>
                        <Settings2 className="w-4 h-4 mr-2" />Configurações
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      {instance.provider_type === 'zernio' ? (<>
                        <DropdownMenuItem onClick={() => zernioRun(instance, 'status')} disabled={zernioBusy === instance.id}>
                          <Activity className="w-4 h-4 mr-2" />Conferir na Meta
                        </DropdownMenuItem>
                        {instance.status === 'connected' ? (
                          <DropdownMenuItem onClick={() => setDisconnectDialogInstance(instance)} disabled={zernioBusy === instance.id}>
                            <Unplug className="w-4 h-4 mr-2" />Desconectar
                          </DropdownMenuItem>
                        ) : (
                          <DropdownMenuItem onClick={() => zernioReconnect(instance)} disabled={zernioBusy === instance.id}>
                            <PlugZap className="w-4 h-4 mr-2" />Reconectar (cadastro da Meta)
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem onClick={() => zernioRun(instance, 'sync_templates')} disabled={zernioBusy === instance.id || instance.status !== 'connected'}>
                          <LayoutTemplate className="w-4 h-4 mr-2" />Sincronizar modelos
                        </DropdownMenuItem>
                      </>) : instance.status !== 'connected' && !isOfficialProvider(instance.provider_type) && (
                        <DropdownMenuItem onClick={() => openQrModal(instance)}>
                          <QrCode className="w-4 h-4 mr-2" />Conectar via QR Code
                        </DropdownMenuItem>
                      )}
                      {!instance.is_default && (
                        <DropdownMenuItem onClick={() => setDefaultInstance.mutate(instance.id)}>
                          <Star className="w-4 h-4 mr-2" />Definir como padrão
                        </DropdownMenuItem>
                      )}
                      {!isOfficialProvider(instance.provider_type) && (
                        <DropdownMenuItem
                          onClick={() => handleReconfigureWebhook(instance)}
                          disabled={reconfiguringWebhook === instance.id}
                        >
                          <Webhook className="w-4 h-4 mr-2" />
                          {reconfiguringWebhook === instance.id ? 'Reconfigurando...' : 'Reconfigurar webhook'}
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => setDeleteDialogInstance(instance)}>
                        <Trash2 className="w-4 h-4 mr-2" />Remover
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <AddInstanceDialog open={isAddDialogOpen} onOpenChange={setIsAddDialogOpen} />
      <ZernioConnectDialog open={isZernioOpen} onOpenChange={setIsZernioOpen} />

      {/* Settings Modal */}
      <Dialog open={!!settingsInstance} onOpenChange={(open) => !open && setSettingsInstance(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Settings2 className="w-5 h-5 text-muted-foreground" />
              Configurações · {settingsInstance?.name}
            </DialogTitle>
          </DialogHeader>

          <div className="divide-y divide-[var(--via-navy-08)]">
            {/* Teto diário e aquecimento */}
            <div className="py-4 space-y-3">
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-[10px] bg-[var(--via-navy-05)]"><Gauge className="w-4 h-4 text-muted-foreground" /></div>
                <div className="flex-1 space-y-1">
                  <label htmlFor="instance-daily-cap" className="text-sm font-medium text-foreground">Teto de mensagens por dia</label>
                  <p className="text-xs text-muted-foreground">Somando campanha, fluxo, follow-up e abordagem 1 a 1. Passou do teto, o resto sai no dia seguinte.</p>
                  <Input
                    id="instance-daily-cap"
                    type="number"
                    inputMode="numeric"
                    min={DAILY_CAP_MIN}
                    max={DAILY_CAP_MAX}
                    value={settingsValues.daily_cap}
                    onChange={(e) => setSettingsValues((prev) => ({ ...prev, daily_cap: Number(e.target.value) }))}
                    className="w-32 font-mono tabular-nums"
                  />
                </div>
              </div>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="p-2 rounded-[10px] bg-[var(--via-navy-05)]"><TrendingUp className="w-4 h-4 text-muted-foreground" /></div>
                  <div>
                    <p className="text-sm font-medium text-foreground">Aquecimento do número</p>
                    <p className="text-xs text-muted-foreground">
                      Número novo começa devagar: 20 por dia na 1ª semana, 40 na 2ª, 80 na 3ª, dobrando por semana até o teto acima. Religar recomeça em 20.
                    </p>
                  </div>
                </div>
                <Switch
                  checked={settingsValues.warmup_enabled}
                  onCheckedChange={(val) => setSettingsValues((prev) => ({ ...prev, warmup_enabled: val }))}
                  aria-label="Aquecimento do número"
                />
              </div>
            </div>

            {/* Opções da Evolution: o número oficial (Meta ou Zernio) não tem */}
            {settingsInstance && !isOfficialProvider(settingsInstance.provider_type) && (<>
            {/* Reject Calls */}
            <div className="py-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-[10px] bg-[var(--via-navy-05)]"><PhoneOff className="w-4 h-4 text-muted-foreground" /></div>
                  <div>
                    <p className="text-sm font-medium text-foreground">Rejeitar chamadas</p>
                    <p className="text-xs text-muted-foreground">Rejeita automaticamente chamadas recebidas</p>
                  </div>
                </div>
                <Switch
                  checked={settingsValues.reject_call}
                  onCheckedChange={(val) => setSettingsValues((prev) => ({ ...prev, reject_call: val }))}
                />
              </div>
              {settingsValues.reject_call && (
                <div className="ml-11 space-y-1">
                  <label className="text-xs font-medium text-muted-foreground">Mensagem automática de rejeição</label>
                  <Textarea
                    placeholder="Ex: Desculpe, não recebemos ligações. Envie sua mensagem por texto."
                    value={settingsValues.msg_call}
                    onChange={(e) => setSettingsValues((prev) => ({ ...prev, msg_call: e.target.value }))}
                    className="resize-none text-sm"
                    rows={3}
                  />
                </div>
              )}
            </div>

            {/* Ignore Groups */}
            <div className="flex items-center justify-between py-4">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-[10px] bg-[var(--via-navy-05)]"><Users className="w-4 h-4 text-muted-foreground" /></div>
                <div>
                  <p className="text-sm font-medium text-foreground">Ignorar grupos</p>
                  <p className="text-xs text-muted-foreground">Não processa mensagens de grupos do WhatsApp</p>
                </div>
              </div>
              <Switch
                checked={!settingsValues.reply_to_groups}
                onCheckedChange={(val) => setSettingsValues((prev) => ({ ...prev, reply_to_groups: !val }))}
              />
            </div>

            {/* Always Online */}
            <div className="flex items-center justify-between py-4">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-[10px] bg-[var(--via-navy-05)]"><Radio className="w-4 h-4 text-muted-foreground" /></div>
                <div>
                  <p className="text-sm font-medium text-foreground">Sempre online</p>
                  <p className="text-xs text-muted-foreground">Mantém o WhatsApp sempre com status online</p>
                </div>
              </div>
              <Switch
                checked={settingsValues.always_online}
                onCheckedChange={(val) => setSettingsValues((prev) => ({ ...prev, always_online: val }))}
              />
            </div>

            {/* Read Messages */}
            <div className="flex items-center justify-between py-4">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-[10px] bg-[var(--via-navy-05)]"><BookOpen className="w-4 h-4 text-muted-foreground" /></div>
                <div>
                  <p className="text-sm font-medium text-foreground">Marcar como lido</p>
                  <p className="text-xs text-muted-foreground">Marca automaticamente todas as mensagens como lidas</p>
                </div>
              </div>
              <Switch
                checked={settingsValues.read_messages}
                onCheckedChange={(val) => setSettingsValues((prev) => ({ ...prev, read_messages: val }))}
              />
            </div>

            {/* Webhook Enabled */}
            <div className="flex items-center justify-between py-4">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-[10px] bg-[var(--via-navy-05)]"><Power className="w-4 h-4 text-muted-foreground" /></div>
                <div>
                  <p className="text-sm font-medium text-foreground">Webhook ativo</p>
                  <p className="text-xs text-muted-foreground">Desative para pausar o recebimento de mensagens desta instância</p>
                </div>
              </div>
              <Switch
                checked={settingsValues.webhook_enabled}
                onCheckedChange={(val) => setSettingsValues((prev) => ({ ...prev, webhook_enabled: val }))}
              />
            </div>
            </>)}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setSettingsInstance(null)} disabled={isSavingSettings}>Cancelar</Button>
            <Button onClick={handleSaveSettings} disabled={isSavingSettings}>
              {isSavingSettings ? (<><RefreshCw className="w-4 h-4 mr-2 animate-spin" />Salvando...</>) : 'Salvar configurações'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* QR Code Modal */}
      <Dialog open={!!viewQrInstance} onOpenChange={(open) => !open && closeQrModal()}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>QR Code · {viewQrInstance?.name}</DialogTitle></DialogHeader>
          {qrConnected ? (
            <div className="flex flex-col items-center py-8 gap-3">
              <CheckCircle className="w-12 h-12 text-success" />
              <p className="font-medium text-foreground">Conectado</p>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-3">
              <div className="w-48 h-48 rounded-2xl border border-[var(--via-navy-10)] bg-card shadow-card flex items-center justify-center overflow-hidden">
                {qrLoading ? <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" /> :
                  qrCode ? <img src={qrCode.startsWith('data:') ? qrCode : `data:image/png;base64,${qrCode}`} alt="QR" className="w-full h-full object-contain p-2" /> :
                  <QrCode className="w-10 h-10 text-muted-foreground" />}
              </div>
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground"><RefreshCw className="w-3 h-3 animate-spin" />Aguardando conexão...</div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Desconectar da Zernio (o número sai da Meta até reconectar) */}
      <AlertDialog open={!!disconnectDialogInstance} onOpenChange={(open) => !open && setDisconnectDialogInstance(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Desconectar o número oficial?</AlertDialogTitle>
            <AlertDialogDescription>
              "{disconnectDialogInstance?.name}" sai da Zernio e para de enviar e receber. A instância fica aqui, desconectada: para voltar, use Reconectar e refaça o cadastro da Meta.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={async () => { const inst = disconnectDialogInstance; setDisconnectDialogInstance(null); if (inst) await zernioRun(inst, 'disconnect'); }}>Desconectar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete confirmation */}
      <AlertDialog open={!!deleteDialogInstance} onOpenChange={(open) => !open && setDeleteDialogInstance(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover instância?</AlertDialogTitle>
            <AlertDialogDescription>Essa ação irá desconectar e remover a instância "{deleteDialogInstance?.name}"{deleteDialogInstance?.provider_type === 'zernio' ? ', inclusive na Zernio' : ''}.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">Remover</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

type SendUsageProps = { instance: WhatsAppInstance; sentToday?: number; cap?: number | null };

// Enviados hoje / teto efetivo (com aquecimento) do número.
function SendUsage({ instance, sentToday, cap }: SendUsageProps) {
  const limits = limitsOf(instance);
  const dailyCap = limits.daily_cap ?? DEFAULT_DAILY_CAP;
  const warming = (limits.warmup_enabled ?? true) && warmupCap(limits.warmup_started_at, dailyCap) < dailyCap;
  const effective = cap ?? null;
  const atCap = effective !== null && sentToday !== undefined && sentToday >= effective;
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
      <span className={atCap ? "pill pill--solid" : "pill pill--soft"}>
        hoje <span className="font-mono tabular-nums">{sentToday ?? 0} de {effective ?? '…'}</span>
      </span>
      {warming && (
        <span className="pill pill--soft">aquecendo · semana <span className="font-mono tabular-nums">{warmupWeek(limits.warmup_started_at)}</span></span>
      )}
      {atCap && <span className="text-[11px] text-muted-foreground">teto do dia atingido, volta amanhã</span>}
    </div>
  );
}
