import { Link } from "react-router-dom";
import { Loader2, Plus, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import PageHeader from "@/components/layout/PageHeader";
import ListFoldersManager from "@/components/contacts/ListFoldersManager";
import { useContacts } from "@/hooks/useContacts";
import { useModules } from "@/hooks/useModules";
import { sectorSuggestions, type SuggestionGroup } from "@/lib/listFolders";

// Página Pastas (menu lateral › Prospecção): organizar as listas por setor ou do jeito que o cliente quiser.
export default function FoldersPage() {
  const { lists, listsLoading } = useContacts();
  const modules = useModules();

  return (
    <div className="max-w-3xl space-y-6 animate-fade-in-up">
      <PageHeader
        className="mb-0"
        eyebrow="Prospecção"
        title="Pastas"
        description="Separe as listas por setor para achar, exportar e abordar cada público de uma vez. Crie quantas pastas quiser, com o nome que quiser."
        actions={
          <Button variant="outline" className="gap-2" asChild>
            <Link to="/contacts"><Users className="h-4 w-4" /> Contatos e listas</Link>
          </Button>
        }
      />

      <section className="glass-card p-6">
        {listsLoading ? (
          <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
        ) : (
          <ListFoldersManager
            lists={lists}
            ninaOn={modules.state.entrega_nina}
            extra={({ create, folderNames, creating }) => {
              const suggestions = sectorSuggestions(folderNames, { b2b: modules.state.b2b, b2c: modules.state.b2c });
              if (!suggestions.length) return null;
              const groups: Array<{ id: SuggestionGroup; title: string }> = [
                { id: "b2b", title: "Empresas (B2B)" },
                { id: "b2c", title: "Pessoas (B2C)" },
              ];
              return (
                <div className="space-y-3" aria-labelledby="sector-title">
                  <div>
                    <h3 id="sector-title" className="text-sm font-medium text-foreground">Criar pasta por setor</h3>
                    <p className="text-[13px] text-muted-foreground">
                      Um clique cria a pasta. São atalhos, não uma lista fechada: use o campo acima para qualquer outro nome.
                    </p>
                  </div>
                  {groups.map((g) => {
                    const items = suggestions.filter((s) => s.group === g.id);
                    if (!items.length) return null;
                    return (
                      <div key={g.id} className="space-y-1.5">
                        <p className="eyebrow">{g.title}</p>
                        <div className="flex flex-wrap gap-2">
                          {items.map((s) => (
                            <button
                              key={s.name} type="button" disabled={creating} onClick={() => void create(s.name)}
                              aria-label={`Criar a pasta ${s.name}`}
                              className="pill pill--soft inline-flex items-center gap-1 px-3 py-1 text-[13px] text-foreground transition-colors hover:bg-[var(--via-navy-08)] focus-visible:outline-none focus-visible:shadow-[var(--via-shadow-focus)] disabled:opacity-50"
                            >
                              <Plus className="h-3 w-3" aria-hidden /> {s.name}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            }}
          />
        )}
      </section>
    </div>
  );
}
