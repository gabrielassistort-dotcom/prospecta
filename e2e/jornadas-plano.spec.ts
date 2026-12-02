// Jornadas do plano de eficácia que faltavam: 1º admin, campanha com opt-out, desfecho de tarefa
// e a variante da abertura escolhida no Compor indo no envio.
// Mesmo Supabase falso de fixtures/supabase-mock.ts; seletores por papel e rótulo acessível.
import { test, expect, USER, CONTACT_OK, CONTACT_OPTOUT, LIST_ID } from "./fixtures/supabase-mock";

test.describe("Jornadas do plano", () => {
  test("(f) cadastro do primeiro admin entra no app como admin e abre o assistente de configuração", async ({ page, supa }) => {
    // Projeto zerado: ninguém cadastrado, assistente nunca concluído, cadastro aberto para o 1º admin.
    supa.db.user_roles = [];
    supa.db.profiles = [];
    supa.db.app_settings = supa.db.app_settings.filter((s) => s.key !== "setup_wizard_completed");
    supa.onRpc("signup_open", () => true);
    supa.onRpc("signup_mode", () => "bootstrap");

    await page.goto("/auth");
    await page.getByRole("button", { name: "Não tem conta? Criar conta" }).click();
    await expect(page.getByRole("heading", { name: "Criar o primeiro acesso" })).toBeVisible();

    await page.getByLabel("Nome completo").fill(USER.full_name);
    await page.getByLabel("E-mail").fill(USER.email);
    await page.getByLabel("Senha").fill("senha-de-teste");
    await page.getByRole("button", { name: "Cadastrar" }).click();

    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { name: "Configuração inicial" })).toBeVisible();
    // O papel veio do "trigger": primeiro usuário vira admin, e a tela trata como admin.
    expect(supa.db.user_roles).toEqual([expect.objectContaining({ user_id: USER.id, role: "admin" })]);
    await expect(page.getByText("administrador", { exact: true })).toBeVisible();
  });

  test("(g) campanha: contato em opt-out aparece fora e não entra nos destinatários", async ({ loggedIn: page, supa }) => {
    supa.db.message_templates = [{
      id: "00000000-0000-4000-8000-0000000000f1", name: "Convite avaliação", category: "prospecção",
      content: "Oi! Temos horário de avaliação esta semana.", message_type: "text", media_urls: [], created_at: new Date().toISOString(),
    }];
    // O servidor confere de novo cada destinatário e devolve o motivo de quem barrou (skipped_reason).
    supa.onFunction("broadcast-processor", (body) => {
      const recipients = supa.db.broadcast_recipients.filter((r) => r.campaign_id === body.campaign_id);
      const optout = new Set(supa.db.contacts.filter((c) => c.status === "optout").map((c) => c.id));
      for (const r of recipients) {
        Object.assign(r, optout.has(String(r.contact_id)) ? { status: "skipped", skipped_reason: "optout" } : { status: "sent" });
      }
      const skipped = recipients.filter((r) => r.status === "skipped");
      return { success: true, sent: recipients.length - skipped.length, skipped: skipped.map((r) => ({ id: r.id, skipped_reason: r.skipped_reason })) };
    });

    await page.goto("/campaigns");
    await page.getByRole("button", { name: /Nova campanha/ }).click();
    await page.getByRole("button", { name: /Contatos e listas/ }).click();
    await page.getByRole("button", { name: "Próximo" }).click();

    // A lista tem a Carla e o Otávio (opt-out).
    await page.getByRole("button", { name: /Clínicas Floripa/ }).click();
    await expect(page.getByText("contatos selecionados")).toContainText("2");
    await page.getByRole("button", { name: "Próximo" }).click();

    await page.getByRole("button", { name: /Convite avaliação/ }).click();
    await page.getByRole("button", { name: "Próximo" }).click();

    await page.getByLabel("Ex: Promoção Janeiro").fill("Avaliação outubro");
    await page.getByRole("combobox").filter({ hasText: "Selecione a instância" }).click();
    await page.getByRole("option", { name: /Comercial/ }).click();
    await page.getByRole("combobox", { name: "Base legal desta lista" }).click();
    await page.getByRole("option", { name: "Legítimo interesse" }).click();

    await expect(page.getByText("Otávio Saiu · pediu para sair")).toBeVisible();
    await expect(page.getByText("Fora da campanha", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Disparar" }).click();
    await expect.poll(() => supa.callsTo("broadcast-processor").length).toBe(1);

    const campaign = supa.db.broadcast_campaigns.find((c) => c.name === "Avaliação outubro");
    expect(campaign).toMatchObject({ total_recipients: 1, legal_basis: "legitimo_interesse" });
    const recipients = supa.db.broadcast_recipients.filter((r) => r.campaign_id === campaign?.id);
    expect(recipients.map((r) => r.contact_id)).toEqual([CONTACT_OK]);
    // Nada em opt-out chegou ao servidor, então nada voltou barrado.
    expect(recipients.filter((r) => r.status === "sent").map((r) => r.contact_id)).not.toContain(CONTACT_OPTOUT);
    expect(recipients.some((r) => r.skipped_reason)).toBe(false);
  });

  test("(h) Tarefas: concluir a DM com \"Respondeu\" grava outcome respondeu", async ({ loggedIn: page, supa }) => {
    const TASK_ID = "00000000-0000-4000-8000-0000000000d1";
    supa.db.sdr_tasks = [{
      id: TASK_ID, contact_id: CONTACT_OK, enrollment_id: null, type: "instagram_dm", title: "Mandar DM no Instagram",
      body: "Oi Carla! Vi seu comentário sobre harmonização.", due_at: new Date().toISOString(), status: "open", outcome: null,
      owner_id: USER.id, created_at: new Date().toISOString(),
      contacts: { id: CONTACT_OK, name: "Carla Souza", phone: "5548999990001", company: "Clínica Sorriso", custom_fields: { instagram: "carlasorriso" } },
    }];

    await page.goto("/tarefas");
    await expect(page.getByRole("heading", { name: "Tarefas" })).toBeVisible();

    const update = page.waitForRequest((r) => r.method() === "PATCH" && r.url().includes("/rest/v1/sdr_tasks"));
    await page.getByRole("button", { name: "Outro desfecho para Carla Souza" }).click();
    await page.getByRole("menuitem", { name: /^Respondeu/ }).click();

    const body = (await update).postDataJSON();
    expect(body).toMatchObject({ status: "done", outcome: "respondeu" });
    await expect.poll(() => supa.db.sdr_tasks[0]).toMatchObject({ status: "done", outcome: "respondeu" });
    await expect(page.getByText(/Resposta registrada no histórico/)).toBeVisible();
  });

  test("(i) Compor envia com a variante: escolher a abertura B manda opener_variant 'B' ao outreach-send", async ({ loggedIn: page, supa }) => {
    const OPENERS = ["Oi, Carla! Vi a agenda de sábado da Sorriso.", "Carla, uma ideia rápida para a Clínica Sorriso.", "Oi Carla, tudo bem?"];
    supa
      .onFunction("generate-opener", (body) => ({
        results: (body.contact_ids as string[]).map((id) => ({ contact_id: id, openers: OPENERS, variants: ["A", "B", "C"] })),
        pending: [],
      }))
      .onFunction("outreach-send", (body) => {
        const contacts = (body.contacts as Array<{ contact_id: string }>) ?? [];
        return { sent: contacts.length, failed: 0, skipped: 0, pending: [], results: contacts.map((c) => ({ contact_id: c.contact_id, success: true, row_id: `row-${c.contact_id}` })) };
      });

    await page.goto("/mensagens/compor");
    await page.getByRole("checkbox", { name: "Marcar Carla Souza" }).click();
    await page.getByRole("button", { name: /Gerar mensagens para 1 contato/ }).click();
    await expect.poll(() => supa.callsTo("generate-opener").length).toBe(1);

    const suggestions = page.getByRole("radiogroup", { name: "Sugestões para Carla Souza" });
    await suggestions.getByRole("radio", { name: OPENERS[1] }).click();
    await expect(suggestions.getByRole("radio", { name: OPENERS[1] })).toHaveAttribute("aria-checked", "true");

    // Editar depois de escolher mantém a variante de origem.
    const message = page.getByRole("textbox", { name: "Mensagem para Carla Souza" });
    await message.fill(`${OPENERS[1]} Posso te mandar?`);

    await page.getByRole("button", { name: /Enviar 1 mensagem/ }).click();
    await expect(page.getByText("Abordagem concluída")).toBeVisible();

    const sends = supa.callsTo("outreach-send");
    expect(sends).toHaveLength(1);
    expect(sends[0].body).toMatchObject({
      action: "send_bulk", origin: "compor",
      contacts: [{ contact_id: CONTACT_OK, text: `${OPENERS[1]} Posso te mandar?`, opener_variant: "B" }],
    });
  });
});

test.describe("Jornadas da revisão de lançamento", () => {
  test("(j) convite: admin cria o convite com papel e o link abre o formulário de senha", async ({ loggedIn: page, supa }) => {
    await page.goto("/users");
    await page.getByLabel("E-mail", { exact: true }).fill("nova@empresa.test");
    await page.getByRole("button", { name: "Convidar" }).click();
    await expect(page.getByText("nova@empresa.test")).toBeVisible();
    await expect(page.getByRole("button", { name: /Copiar link do convite de nova@empresa.test/ })).toBeVisible();
    expect(supa.db.invites).toEqual([expect.objectContaining({ email: "nova@empresa.test", role: "user" })]);
  });

  test("(j') o link do convite abre o formulário de senha mesmo com o cadastro fechado", async ({ page }) => {
    // Sem sessão e com signup_mode = 'invite' (padrão do banco falso): o formulário aparece e o banco confere o convite.
    // O link leva o token do convite (R9); o cadastro manda o token para o banco conferir.
    const cadastros: string[] = [];
    page.on("request", (r) => { if (r.url().includes("/auth/v1/signup")) cadastros.push(r.postData() ?? ""); });
    await page.goto("/auth?convite=tok123abc");
    await expect(page.getByRole("heading", { name: "Criar sua senha" })).toBeVisible();
    await page.getByLabel("Nome completo").fill("Nova Pessoa");
    await page.getByLabel("E-mail").fill("nova@empresa.test");
    await page.getByLabel("Senha", { exact: true }).fill("senha-forte-123");
    await page.getByRole("button", { name: "Criar senha e entrar" }).click();
    await expect.poll(() => cadastros.length).toBe(1);
    expect(JSON.parse(cadastros[0]).data).toEqual(expect.objectContaining({ invite_token: "tok123abc" }));
    // Sem o parâmetro, o cadastro fica fechado.
    await page.goto("/auth");
    await expect(page.getByRole("heading", { name: "Entrar no Prospecta AI" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Não tem conta? Criar conta" })).toHaveCount(0);
  });

  test("(o) esqueci minha senha: pede o link, e o link vencido oferece outro", async ({ page, supa }) => {
    void supa;
    const pedidos: string[] = [];
    page.on("request", (r) => { if (r.url().includes("/auth/v1/recover")) pedidos.push(r.postData() ?? ""); });
    await page.goto("/auth");
    await page.getByRole("button", { name: "Esqueci minha senha" }).click();
    await expect(page.getByRole("heading", { name: "Esqueceu a senha?" })).toBeVisible();
    await page.getByLabel("E-mail").fill("ana@empresa.test");
    await page.getByRole("button", { name: "Enviar link" }).click();
    await expect(page.getByRole("heading", { name: "Confira seu e-mail." })).toBeVisible();
    expect(pedidos.some((b) => b.includes("ana@empresa.test"))).toBe(true);

    // Link aberto sem sessão (vencido ou já usado): explica e oferece outro.
    await page.goto("/auth?redefinir=1#error=access_denied&error_code=otp_expired");
    await expect(page.getByRole("heading", { name: "Este link expirou." })).toBeVisible();
    await page.getByRole("button", { name: "Pedir outro link" }).click();
    await expect(page.getByRole("heading", { name: "Esqueceu a senha?" })).toBeVisible();
  });

  test("(o') link de redefinir válido: senha nova nos dois campos e entra no app", async ({ loggedIn: page }) => {
    await page.goto("/auth?redefinir=1");
    await expect(page.getByRole("heading", { name: "Crie uma senha nova." })).toBeVisible();
    await page.getByLabel(/Senha nova/).fill("senha-nova-123");
    await page.getByLabel("Repita a senha nova").fill("senha-nova-123");
    await page.getByRole("button", { name: "Salvar senha e entrar" }).click();
    await expect(page).toHaveURL(/\/$/);
  });

  test("(k) recursos: abordagem desligada some do menu e do Cmd+K; o núcleo fica", async ({ loggedIn: page, supa }) => {
    supa.db.app_modules = [
      { key: "abordagem", enabled: false }, { key: "whatsapp_envio", enabled: false }, { key: "validacao_whatsapp", enabled: false },
      { key: "pipeline", enabled: true }, { key: "enriquecimento", enabled: true }, { key: "b2b", enabled: true }, { key: "b2c", enabled: true },
    ];
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Navegação principal" });
    await expect(nav.getByRole("link", { name: "Busca de leads" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Ajuda" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Compor" })).toHaveCount(0);
    await expect(nav.getByRole("link", { name: "Campanhas" })).toHaveCount(0);
    await expect(nav.getByRole("link", { name: "Instâncias WhatsApp" })).toHaveCount(0);

    await page.keyboard.press(process.platform === "darwin" ? "Meta+K" : "Control+K");
    const palette = page.getByRole("dialog");
    await palette.getByPlaceholder("Para onde você quer ir?").fill("Campanhas");
    await expect(palette.getByText(/Nenhuma tela com esse nome/)).toBeVisible();
  });

  test("(l) ajuda: buscar Apollo mostra a pergunta do plano grátis e o guia da chave", async ({ loggedIn: page }) => {
    await page.goto("/ajuda");
    await page.getByLabel("Buscar na ajuda").fill("Apollo");
    // FAQ aberto (sem sanfona): a pergunta é um título da seção.
    await expect(page.getByRole("heading", { name: /O teste da Apollo deu certo/ })).toBeVisible();
    await page.getByRole("link", { name: /Chave da Apollo/ }).click();
    await expect(page.getByRole("heading", { name: "Chave da Apollo" })).toBeVisible();
    await expect(page.getByText(/busca pela API exige plano pago/)).toBeVisible();
  });

  // Canal oficial fora da tela desde 28/10/2026 (WHATSAPP_OFICIAL_VISIVEL = false); volta quando a chave for ligada.
  test.skip("(m) WhatsApp oficial: admin salva os IDs e o token, e o Testar mostra o número conectado", async ({ loggedIn: page, supa }) => {
    supa.onRpc("app_secret_status", () => [{ key: "meta_access_token", configured: true, hint: "abcd", updated_at: new Date().toISOString() }]);
    supa.onFunction("meta-whatsapp", (body) => {
      if (body.action === "sync_templates") {
        supa.db.meta_templates = [
          { id: "t1", meta_id: "111", name: "abertura_b2b", language: "pt_BR", category: "MARKETING", status: "APPROVED", body_text: "Oi {{1}}, vi a {{2}}.", variable_count: 2, rejected_reason: null, synced_at: new Date().toISOString() },
          { id: "t2", meta_id: "222", name: "promo_fria", language: "pt_BR", category: "MARKETING", status: "REJECTED", body_text: "Compre já", variable_count: 0, rejected_reason: "INVALID_FORMAT", synced_at: new Date().toISOString() },
        ];
        return { ok: true, message: "2 modelo(s) sincronizado(s), 1 aprovado(s).", total: 2, approved: 1 };
      }
      return {
        ok: true, message: "Conectado: +55 48 99999-0001 (Acme).",
        status: { ok: true, message: "Conectado", display_phone_number: "+55 48 99999-0001", verified_name: "Acme", quality_rating: "GREEN" },
      };
    });
    await page.goto("/settings");
    await expect(page.getByText("WhatsApp oficial (Meta)")).toBeVisible();
    // O cartão da Meta: o bloco mais interno que tem o título e o botão Testar (o do Flow CRM fica logo abaixo).
    const card = page.locator("div").filter({ has: page.getByText("WhatsApp oficial (Meta)", { exact: true }) }).filter({ has: page.getByRole("button", { name: "Testar" }) }).last();
    await page.getByLabel("Phone Number ID").fill("123456789012345");
    await page.getByLabel("ID da conta do WhatsApp Business (WABA)").fill("987654321098765");
    await card.getByRole("button", { name: "Salvar" }).click();
    await expect.poll(() => supa.db.app_settings?.find((r) => r.key === "meta_waba_id")?.value).toBe("987654321098765");
    await card.getByRole("button", { name: "Testar" }).click();
    await expect(page.getByText("+55 48 99999-0001 · Acme · qualidade alta")).toBeVisible();
    await expect.poll(() => supa.callsTo("meta-whatsapp").map((c) => c.body.action)).toEqual(["test"]);

    // Etapa 2: com o número conectado, a lista de modelos aparece e sincroniza.
    await card.getByRole("button", { name: "Sincronizar modelos" }).click();
    await expect(card.getByText("abertura_b2b")).toBeVisible();
    await expect(card.getByText("aprovado", { exact: true })).toBeVisible();
    await expect(card.getByText("Motivo da Meta: INVALID_FORMAT")).toBeVisible();
    await expect(card.getByText(/1 de 2 aprovado/)).toBeVisible();
  });

  // Canal oficial fora da tela desde 28/10/2026 (WHATSAPP_OFICIAL_VISIVEL = false); volta quando a chave for ligada.
  test.skip("(n) campanha pelo número oficial: modelo aprovado, variáveis e número fixo", async ({ loggedIn: page, supa }) => {
    supa.db.whatsapp_instances.push({
      id: "00000000-0000-4000-8000-0000000000a9", name: "Acme (oficial)", instance_name: "meta-123456789012345", provider_type: "official",
      status: "connected", phone_number: "+55 48 99999-0001", is_active: true, is_default: false, created_at: new Date().toISOString(),
    });
    supa.db.meta_templates = [{
      id: "00000000-0000-4000-8000-0000000000b1", meta_id: "111", name: "abertura_b2b", language: "pt_BR", category: "MARKETING",
      status: "APPROVED", body_text: "Oi {{1}}, vi a {{2}} e queria conversar.", variable_count: 2, rejected_reason: null, synced_at: new Date().toISOString(),
    }];
    supa.onFunction("broadcast-processor", () => ({ success: true }));

    await page.goto("/campaigns");
    await page.getByRole("button", { name: /Nova campanha/ }).click();
    await page.getByRole("button", { name: /Contatos e listas/ }).click();
    await page.getByRole("button", { name: "Próximo" }).click();
    await page.getByRole("button", { name: /Clínicas Floripa/ }).click();
    await page.getByRole("button", { name: "Próximo" }).click();

    await page.getByRole("button", { name: "Número oficial (Meta)" }).click();
    await expect(page.getByRole("button", { name: "Próximo" })).toBeDisabled();
    await page.getByRole("button", { name: /abertura_b2b/ }).click();
    // {{1}} = nome e {{2}} = empresa já vêm sugeridos; a prévia usa o primeiro contato.
    await expect(page.getByText("Oi Carla Souza, vi a Clínica Sorriso e queria conversar.")).toBeVisible();
    await page.getByRole("button", { name: "Próximo" }).click();

    await page.getByLabel("Ex: Promoção Janeiro").fill("Oficial outubro");
    await expect(page.getByRole("combobox").filter({ hasText: "Acme (oficial)" })).toBeVisible();
    await page.getByRole("combobox", { name: "Base legal desta lista" }).click();
    await page.getByRole("option", { name: "Legítimo interesse" }).click();
    await page.getByRole("button", { name: "Disparar" }).click();
    await expect.poll(() => supa.callsTo("broadcast-processor").length).toBe(1);

    const campaign = supa.db.broadcast_campaigns.find((c) => c.name === "Oficial outubro");
    expect(campaign).toMatchObject({
      instance_id: "00000000-0000-4000-8000-0000000000a9",
      meta_template_id: "00000000-0000-4000-8000-0000000000b1",
      meta_template_params: ["nome", "empresa"],
      message_type: "text",
      rotation_strategy: "single",
    });
  });

  test("(o) canal oficial escondido: sem cartão da Meta e sem \"Enviar por\" mesmo com número oficial conectado", async ({ loggedIn: page, supa }) => {
    supa.db.whatsapp_instances.push({
      id: "00000000-0000-4000-8000-0000000000a9", name: "Acme (oficial)", instance_name: "meta-123456789012345", provider_type: "official",
      status: "connected", phone_number: "+55 48 99999-0001", is_active: true, is_default: false, created_at: new Date().toISOString(),
    });
    await page.goto("/settings");
    await expect(page.getByText("Flow CRM", { exact: true })).toBeVisible();
    await expect(page.getByText("WhatsApp oficial (Meta)")).toHaveCount(0);

    await page.goto("/campaigns");
    await page.getByRole("button", { name: /Nova campanha/ }).click();
    await page.getByRole("button", { name: /Contatos e listas/ }).click();
    await page.getByRole("button", { name: "Próximo" }).click();
    await page.getByRole("button", { name: /Clínicas Floripa/ }).click();
    await page.getByRole("button", { name: "Próximo" }).click();
    await expect(page.getByText("Selecionar template")).toBeVisible();
    await expect(page.getByText("Enviar por")).toHaveCount(0);
  });

  test("(q) Nina escondida: sem seção em Configurações, sem botão na lista e sem guia na Ajuda", async ({ loggedIn: page }) => {
    await page.goto("/settings");
    const secoes = page.getByRole("navigation", { name: "Seções" });
    await expect(secoes.getByRole("button", { name: /Evolution API/ })).toBeVisible();
    await expect(secoes.getByRole("button", { name: /Nina Zernio/ })).toHaveCount(0);
    await secoes.getByRole("button", { name: /Recursos/ }).click();
    await expect(page.getByText("Enviar para o Flow CRM")).toBeVisible();
    await expect(page.getByText("Enviar para a Nina")).toHaveCount(0);

    await page.goto(`/lists/${LIST_ID}`);
    await expect(page.getByRole("button", { name: /Exportar/ }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Enviar para a Nina" })).toHaveCount(0);
    await expect(page.getByText("Aquecimento")).toHaveCount(0);

    await page.goto("/ajuda");
    await expect(page.getByText("Como levo a lista para o Flow CRM?")).toBeVisible();
    await expect(page.getByText(/Nina/)).toHaveCount(0);
  });

  // Nina fora da tela desde 18/11/2026 (NINA_VISIVEL = false); volta quando a chave for ligada.
  test.skip("(p) Nina: seção Nina Zernio em Configurações e \"Enviar para a Nina\" na lista, com confirmação e só WhatsApp verificado", async ({ loggedIn: page, supa }) => {
    supa.onFunction("deliver-nina", () => ({
      ok: true, sent: 1, waiting: 0, duplicated: 0, errors: 0, skipped: 1,
      outcomes: [{ name: "Ana", result: "enviado" }, { name: "Beto", result: "pulado", detail: "opt-out, perdido ou bloqueado" }],
    }));
    await page.goto("/settings");
    // A Nina Zernio tem seção própria em Configurações, ao lado da Evolution API.
    await page.getByRole("navigation", { name: "Seções" }).getByRole("button", { name: /Nina Zernio/ }).click();
    await expect(page.getByLabel("URL da entrada de leads")).toBeVisible();
    await expect(page.getByLabel("Texto de origem padrão")).toBeVisible();
    await expect(page.getByLabel("Teto de primeiros contatos em 24 horas")).toBeVisible();
    await expect(page.getByText("Modelos de aquecimento")).toBeVisible();

    await page.goto(`/lists/${LIST_ID}`);
    await page.getByRole("button", { name: "Enviar para a Nina" }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("Enviar a lista inteira para a Nina?");
    await expect(dialog.getByRole("checkbox")).toBeChecked();
    await dialog.getByRole("button", { name: "Enviar" }).click();
    await expect(page.getByText("1 recebeu o primeiro contato, 1 pulado.")).toBeVisible();
    expect(supa.callsTo("deliver-nina").map((c) => c.body)).toEqual([{ list_id: LIST_ID, contact_ids: [], whatsapp_only: true }]);
  });
});
