import { useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { ChevronLeft, Command as CommandIcon, LogOut, Moon, Search, Settings, Shield, Sun } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/hooks/useAuth";
import { isNavActive } from "@/lib/navigation";
import { useNavGroups } from "@/hooks/useNavGroups";
import { applyTheme, readTheme, type Theme } from "@/lib/theme";
import BrandLogo from "@/components/layout/BrandLogo";
import { AwaitingReplyBadge } from "@/components/layout/ReplyAlerts";

type ContentProps = {
  collapsed?: boolean;
  /** Abre a busca Cmd+K. */
  onSearch: () => void;
  /** Recolher/expandir: só no desktop. */
  onToggle?: () => void;
  /** No drawer do celular, fecha ao navegar. */
  onNavigate?: () => void;
};

// Conteúdo da sidebar (DS Viver de IA): marca, busca, grupos em eyebrow, item de 40px com o ativo em lavagem navy
// e, no rodapé, quem está logado, tema, conta e sair. Sem barra de topo: o que ficava nela mora aqui.
export function SidebarContent({ collapsed = false, onSearch, onToggle, onNavigate }: ContentProps) {
  const location = useLocation();
  const { user, signOut, isAdmin } = useAuth();
  // Só os recursos ligados em Configurações › Recursos.
  const NAV_GROUPS = useNavGroups();
  const [theme, setTheme] = useState<Theme>(readTheme);
  const toggleTheme = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    applyTheme(next);
    setTheme(next);
  };
  const iconCls = "w-[18px] h-[18px] shrink-0";

  const footerItem = (to: string, label: string, Icon: typeof Settings) => (
    <NavLink
      to={to}
      onClick={onNavigate}
      title={collapsed ? label : undefined}
      className={cn("sidebar-item", location.pathname === to && "active", collapsed && "justify-center px-0")}
    >
      <Icon className={iconCls} strokeWidth={2} />
      {!collapsed && <span>{label}</span>}
    </NavLink>
  );

  return (
    <>
      <div className={cn("flex shrink-0 items-center", collapsed ? "justify-center px-2 py-5" : "px-6 py-5")}>
        <BrandLogo withName={!collapsed} mono={collapsed} height={collapsed ? 22 : 24} />
      </div>

      <div className="px-3">
        <button
          type="button"
          onClick={onSearch}
          title={collapsed ? "Buscar módulo ou ação" : undefined}
          className={cn(
            "group flex w-full items-center gap-3 rounded-[var(--via-radius-md)] border border-[var(--via-border)] px-3 py-2 text-[13px] text-[var(--via-text-soft)] transition-colors hover:border-[var(--via-navy-20)]",
            collapsed && "justify-center px-0",
          )}
        >
          <Search className="h-4 w-4 shrink-0 group-hover:text-foreground" strokeWidth={2} />
          {!collapsed && (
            <>
              <span className="flex-1 text-left">Buscar módulo ou ação</span>
              <kbd className="inline-flex items-center gap-0.5 rounded-md bg-[var(--via-gray-100)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--via-text-muted)]">
                <CommandIcon className="h-3 w-3" /> K
              </kbd>
            </>
          )}
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 pb-4 pt-5" aria-label="Navegação principal">
        {NAV_GROUPS.map((group, gi) => (
          <div key={group.label} className={cn(gi > 0 && "mt-6")}>
            {!collapsed ? (
              <p className="eyebrow sidebar-eyebrow mb-2 px-3 select-none">{group.label}</p>
            ) : (
              gi > 0 && <div className="mx-3 mb-3 border-t border-[var(--via-border-soft)]" />
            )}
            <div className="space-y-0.5">
              {group.items.map((item) => (
                <NavLink
                  key={item.path}
                  to={item.path}
                  onClick={onNavigate}
                  title={collapsed ? item.label : undefined}
                  className={cn("sidebar-item", isNavActive(location.pathname, item) && "active", collapsed && "justify-center px-0")}
                >
                  <item.icon className={iconCls} strokeWidth={2} />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                  {!collapsed && item.badge === "awaiting-reply" && <AwaitingReplyBadge className="ml-auto" />}
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </nav>

      <div className="space-y-0.5 border-t border-[var(--via-border-soft)] p-3">
        {user && !collapsed && (
          <div className="px-3 pb-2 pt-1">
            <p className="truncate text-[13px] text-[var(--via-text-muted)]">{user.email}</p>
            <p className="mt-0.5 text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--via-text-soft)]">{isAdmin ? "administrador" : "usuário"}</p>
          </div>
        )}
        {isAdmin && footerItem("/users", "Usuários", Shield)}
        {footerItem("/settings", "Configurações", Settings)}
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={theme === "dark" ? "Usar tema claro" : "Usar tema escuro"}
          title={collapsed ? (theme === "dark" ? "Tema claro" : "Tema escuro") : undefined}
          className={cn("sidebar-item w-full", collapsed && "justify-center px-0")}
        >
          {theme === "dark" ? <Sun className={iconCls} strokeWidth={2} /> : <Moon className={iconCls} strokeWidth={2} />}
          {!collapsed && <span>{theme === "dark" ? "Tema claro" : "Tema escuro"}</span>}
        </button>
        <button
          type="button"
          onClick={() => {
            onNavigate?.();
            signOut();
          }}
          title={collapsed ? "Sair" : undefined}
          className={cn("sidebar-item w-full", collapsed && "justify-center px-0")}
        >
          <LogOut className={iconCls} strokeWidth={2} />
          {!collapsed && <span>Sair</span>}
        </button>
        {onToggle && (
          <button
            type="button"
            onClick={onToggle}
            aria-label={collapsed ? "Expandir menu" : "Recolher menu"}
            className={cn("sidebar-item w-full", collapsed && "justify-center px-0")}
          >
            <ChevronLeft className={cn(iconCls, "transition-transform duration-300", collapsed && "rotate-180")} strokeWidth={2} />
            {!collapsed && <span>Recolher</span>}
          </button>
        )}
      </div>
    </>
  );
}

interface Props {
  collapsed: boolean;
  onToggle: () => void;
  onSearch: () => void;
}

// Sidebar em material chrome (vidro translúcido) no desktop (264px, ou 68px recolhida). Abaixo de 768px vira drawer (AppLayout).
export default function AppSidebar({ collapsed, onToggle, onSearch }: Props) {
  return (
    <aside
      className={cn(
        "ds-chrome fixed left-0 top-0 z-50 hidden h-screen flex-col transition-[width] duration-300 ease-out-soft md:flex",
        collapsed ? "w-[68px]" : "w-[264px]",
      )}
    >
      <SidebarContent collapsed={collapsed} onToggle={onToggle} onSearch={onSearch} />
    </aside>
  );
}
