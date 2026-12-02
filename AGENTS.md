<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

## Regras do projeto

- `supabase/migrations/` é a fonte da verdade do schema: ao aplicar schema no Lovable Cloud, replique os arquivos na ordem de timestamp, statement por statement, e só desvie onde uma restrição da plataforma impedir — registrando o desvio no comentário da migration aplicada.
- Bucket do Storage nunca sai de SQL (`INSERT/UPDATE INTO storage.buckets` é rejeitado): crie com a ferramenta própria e mantenha as políticas de `storage.objects` na migration.
- Nada que dependa do cofre do servidor (`vault.decrypted_secrets`) pode ser escrito ou executado pelo agente: rotinas agendadas que leem `project_url` / `cron_function_key` do Vault precisam ser criadas pelo usuário.
- Depois de cada migration aplicada, confira `build-errors.log`: o arquivo de tipos gerado (`src/integrations/supabase/types.ts`) só fica correto depois que o schema está no banco, e é dele que vêm os erros de `never` no app.

