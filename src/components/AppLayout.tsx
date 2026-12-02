import { Outlet, useLocation } from "react-router-dom";
import { Menu } from "lucide-react";
import AppSidebar, { SidebarContent } from "./AppSidebar";
import BrandLogo from "./layout/BrandLogo";
import CommandPalette from "./layout/CommandPalette";
import ReplyAlerts from "./layout/ReplyAlerts";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useState } from "react";
import { cn } from "@/lib/utils";

// Moldura do DS Viver de IA: sidebar em vidro (chrome), canvas com atmosfera navy, sem barra de topo no desktop (o cabeçalho da página é o topo).
// No celular a sidebar vira drawer e aparece uma barra fina com o menu e a marca.
export default function AppLayout() {
  const [collapsed, setCollapsed] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  // Tela técnica de canvas inteiro (editor de fluxo): sem container nem respiro.
  const telaCheia = /^\/flows\/[^/]+\/edit/.test(useLocation().pathname);
  const openPalette = () => {
    setMenuOpen(false);
    setPaletteOpen(true);
  };

  return (
    <div className="min-h-screen">
      <ReplyAlerts />
      <AppSidebar collapsed={collapsed} onToggle={() => setCollapsed(!collapsed)} onSearch={openPalette} />
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
      <main className={cn("min-h-screen min-w-0 transition-[margin] duration-300 ease-out-soft", collapsed ? "md:ml-[68px]" : "md:ml-[264px]")}>
        <div className="ds-chrome ds-chrome--top sticky top-0 z-30 flex items-center gap-3 px-4 py-3 md:hidden">
          <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
            <SheetTrigger
              aria-label="Abrir menu de navegação"
              className="rounded-[var(--via-radius-sm)] p-1.5 text-foreground transition-colors hover:bg-[var(--via-navy-06)]"
            >
              <Menu className="h-5 w-5" strokeWidth={2} />
            </SheetTrigger>
            <SheetContent side="left" className="flex w-[17rem] max-w-[85vw] flex-col border-[var(--via-border-soft)] bg-sidebar p-0">
              <SheetTitle className="sr-only">Menu</SheetTitle>
              <SidebarContent onSearch={openPalette} onNavigate={() => setMenuOpen(false)} />
            </SheetContent>
          </Sheet>
          <BrandLogo height={18} />
        </div>
        {/* Container: 1152px, respiro de 40px no desktop e 24/16px abaixo. A página nunca rola de lado. */}
        <div className={telaCheia ? "min-w-0" : "mx-auto min-w-0 max-w-6xl overflow-x-hidden px-4 pb-20 pt-6 sm:px-6 sm:pt-8 md:px-10 md:pt-10"}>
          <Outlet />
        </div>
      </main>
    </div>
  );
}
