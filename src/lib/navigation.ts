import {
  LayoutDashboard, Search, Users, Megaphone, Zap, Inbox, Send, AlertTriangle, PenSquare,
  BarChart3, FlaskConical, ListChecks, Smartphone, FolderOpen, Volume2, Kanban, GitBranch, Repeat, Download, FileText, LifeBuoy,
  type LucideIcon,
} from "lucide-react";
import type { ModuleKey, ModuleState } from "@/lib/modules";

export interface NavItem {
  path: string;
  label: string;
  icon: LucideIcon;
  /** Rotas filhas que também acendem o item (ex.: /lists/:id acende Contatos). */
  match?: string[];
  /** Palavras extras para a busca Cmd+K. */
  keywords?: string;
  /** Contador ao lado do item (ex.: respostas aguardando). */
  badge?: "awaiting-reply";
  /** Recurso que precisa estar ligado (qualquer um da lista). Sem isso, o item é do núcleo. */
  module?: ModuleKey | ModuleKey[];
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

// Menu na ordem da jornada: achar o público, abordar, acompanhar e medir.
export const NAV_GROUPS: NavGroup[] = [
  {
    label: "Geral",
    items: [
      { path: "/", label: "Dashboard", icon: LayoutDashboard, keywords: "início visão geral" },
      { path: "/ajuda", label: "Ajuda", icon: LifeBuoy, keywords: "faq guias tutoriais dúvidas chaves apollo" },
    ],
  },
  {
    label: "Prospecção",
    items: [
      { path: "/scraping", label: "Busca de leads", icon: Search, keywords: "nova busca buscar leads apollo linkedin instagram" },
      { path: "/contacts", label: "Contatos e listas", icon: Users, match: ["/lists", "/contacts"], keywords: "leads importar" },
      { path: "/pastas", label: "Pastas", icon: FolderOpen, keywords: "pasta setor segmento segmentação organizar listas" },
      { path: "/pipeline", label: "Pipeline", icon: Kanban, keywords: "negócios kanban status", module: "pipeline" },
    ],
  },
  {
    label: "Abordagem",
    items: [
      { path: "/mensagens/compor", label: "Compor", icon: PenSquare, keywords: "abertura whatsapp e-mail", module: "abordagem" },
      { path: "/mensagens/inbox", label: "Caixa de entrada", icon: Inbox, keywords: "respostas conversas", badge: "awaiting-reply", module: "abordagem" },
      { path: "/mensagens/enviados", label: "Enviados", icon: Send, module: "abordagem" },
      { path: "/mensagens/fila", label: "Falhas de envio", icon: AlertTriangle, keywords: "fila erro reenviar", module: "abordagem" },
      { path: "/tarefas", label: "Tarefas", icon: ListChecks, keywords: "linkedin ligação instagram cadência sdr", module: "abordagem" },
    ],
  },
  {
    label: "Campanhas",
    items: [
      { path: "/campaigns", label: "Campanhas", icon: Megaphone, keywords: "disparo em massa", module: "whatsapp_envio" },
      { path: "/dispatch", label: "Motor de disparo", icon: Zap, module: "whatsapp_envio" },
      { path: "/messages", label: "Modelos de mensagem", icon: FileText, keywords: "templates", module: "whatsapp_envio" },
      { path: "/followup", label: "Follow-up", icon: Repeat, keywords: "sequência", module: "whatsapp_envio" },
      { path: "/flows", label: "Fluxos", icon: GitBranch, keywords: "automação", module: "whatsapp_envio" },
      { path: "/voice-profiles", label: "Vozes", icon: Volume2, keywords: "elevenlabs áudio", module: "whatsapp_envio" },
    ],
  },
  {
    label: "Análises",
    items: [
      { path: "/analytics", label: "Análise de respostas", icon: BarChart3, keywords: "analytics relatório métricas consumo" },
      { path: "/ab-test", label: "Comparar campanhas", icon: FlaskConical, keywords: "teste a/b", module: "whatsapp_envio" },
      { path: "/export", label: "Exportar", icon: Download, keywords: "csv" },
    ],
  },
  {
    label: "Canais",
    items: [
      { path: "/instances", label: "Instâncias WhatsApp", icon: Smartphone, keywords: "evolution qr code zernio oficial meta", module: ["validacao_whatsapp", "abordagem", "whatsapp_envio"] },
    ],
  },
];

export const isNavActive = (pathname: string, item: Pick<NavItem, "path" | "match">): boolean => {
  if (item.path === "/") return pathname === "/";
  return [item.path, ...(item.match || [])].some((p) => pathname === p || pathname.startsWith(`${p}/`));
};

// Item do núcleo sempre aparece; item de módulo aparece se qualquer módulo listado estiver ligado.
export const isNavVisible = (item: Pick<NavItem, "module">, state: ModuleState): boolean => {
  if (!item.module) return true;
  const keys = Array.isArray(item.module) ? item.module : [item.module];
  return keys.some((k) => state[k]);
};

export function filterNavGroups(groups: NavGroup[], state: ModuleState): NavGroup[] {
  return groups
    .map((g) => ({ ...g, items: g.items.filter((i) => isNavVisible(i, state)) }))
    .filter((g) => g.items.length > 0);
}
