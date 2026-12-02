# Provas no banco vivo (Lovable Cloud `mqisxuyzxtmfujlshrpg`, 21/10/2026)

Cada prova é um bloco que monta o cenário, exercita a regra pela porta que o app usa e termina em
`RAISE EXCEPTION 'PROVA_X {json}'`: o banco desfaz tudo e o JSON é a evidência. Depois das sete,
`auth.users`, `contacts`, `conversation_messages` e `whatsapp_instances` seguiam com 0 linhas.

| Prova | Papel | Resultado |
| --- | --- | --- |
| PROVA_CICLO | service_role | dedup por 9º dígito e por @; tarefa "respondeu" grava 2 mensagens e marca o lead; reunião mantida após "perdido"; domínio da lista de exclusão barrado |
| PROVA_RLS_DONO | authenticated (usuário B) | B vê 2 contatos (o dele e o sem dono), não altera o do A, o que cria fica com ele, B não é admin |
| PROVA_DONO_FUNIL | authenticated (usuário B) | 1º cadastro vira admin, convidado vira user; negócio em "Reunião agendada" move o lead; fonte B2C deriva audience; B vê 1 mensagem e 0 negócios alheios |
| PROVA_SAUDE | service_role | 3 opt-outs em 30 envios pausam o número e a pausa persiste; teto de 1 e-mail por remetente barra o 2º; by_opener A 15 / B 15 |
| PROVA_ABERTURA | postgres | by_opener A: 3 enviados, 2 respostas; B: 3 enviados, 0 |
| PROVA_BOUNCE | service_role | bounce suprime o e-mail e deixa o WhatsApp liberado; status segue "contatado"; verdict "bounced" |
| PROVA_ANALYTICS | postgres | Google Maps 40 contatos / 30 abordados / 9 responderam / 3 reuniões, batendo com a contagem manual; 5 contatos de empresa e 2 respostas sem abordagem fora; inbound 20 responderam |

Observação da PROVA_RLS_DONO: no banco vivo o rodízio (`auto_assign_owner = round_robin`) já está ligado, então
um contato inserido sem dono recebe dono na hora. A prova monta o "Sem dono" com o rodízio desligado.

Catálogo conferido contra um Postgres montado do zero com `supabase/migrations/`: políticas (124), gatilhos (8),
restrições (122), índices (87), colunas (473) e `app_settings` (18) com o mesmo hash; funções iguais depois de
criar `schedule_platform_crons()`, que o migrador do Lovable deixou de fora.
