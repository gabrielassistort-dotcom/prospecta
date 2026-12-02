// As 5 jornadas críticas, contra o Supabase falso de fixtures/supabase-mock.ts.
// Seletores por papel e rótulo acessível: se o teste quebra, quem usa leitor de tela também quebrou.
import { test, expect, USER, CONTACT_OK, CONTACT_OPTOUT, LIST_ID } from "./fixtures/supabase-mock";

test.describe("Jornadas críticas", () => {
  test("(a) login leva ao Dashboard com as métricas", async ({ page, supa }) => {
    await page.goto("/auth");

    await page.getByLabel("E-mail").fill(USER.email);
    await page.getByLabel("Senha").fill("senha-de-teste");
    await page.getByRole("button", { name: /entrar/i }).click();

    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { level: 1, name: /Ana/ })).toBeVisible();
    // Dois contatos no banco falso, criados há 2 dias, um deles enriquecido.
    const metric = (label: string | RegExp) => page.getByText(label, { exact: true }).first().locator("..");
    // North Star primeiro, e todo indicador compara com os 7 dias anteriores.
    const kpis = page.locator(".ds-metric");
    await expect(kpis.first()).toContainText("Responderam em 7 dias");
    await expect(kpis.filter({ hasText: "vs. 7 dias anteriores" })).toHaveCount(4);
    await expect(metric("Contatos novos em 7 dias")).toContainText("2 na base · 50% enriquecidos");
    // A tela de login pergunta ao servidor se o cadastro está aberto (signup_mode: bootstrap, open ou invite).
    expect(supa.rpcCalls.some((c) => c.name === "signup_mode")).toBe(true);
  });

  test("(b) Nova busca B2C com fonte conectada chama lead-search-execute", async ({ loggedIn: page, supa }) => {
    await page.goto("/scraping");
    await page.getByRole("button", { name: /manual/i }).click();
    await expect(page.getByRole("heading", { name: "Nova busca" })).toBeVisible();

    await page.getByRole("radiogroup", { name: "Público" }).getByRole("radio", { name: /Pessoas \(B2C\)/ }).click();
    // Instagram vem do Apify, que está conectado no banco falso.
    const instagram = page.getByRole("button", { name: /^Instagram/ });
    await expect(instagram).toBeEnabled();
    await instagram.click();
    await expect(instagram).toHaveAttribute("aria-pressed", "true");

    await page.getByLabel("Nome da busca").fill("Beach tennis · Floripa");
    await page.getByLabel(/Termo de busca/).fill("professor de beach tennis");
    await page.getByLabel("Instagram · hashtags").fill("beachtennisfloripa");
    await page.getByRole("button", { name: /Executar (busca|\d+ buscas)/ }).click();

    await expect.poll(() => supa.callsTo("lead-search-execute").length).toBeGreaterThan(0);
    const created = supa.db.lead_searches.find((s) => s.name === "Beach tennis · Floripa" || String(s.name).includes("Beach tennis"));
    expect(created).toBeTruthy();
    expect(created?.audience).toBe("b2c");
    expect(supa.callsTo("lead-search-execute")[0].body).toMatchObject({ searchId: created?.id });
  });

  test("(c) Compor: escolher contato, gerar abertura e enviar chama outreach-send", async ({ loggedIn: page, supa }) => {
    supa
      .onFunction("generate-opener", (body) => ({
        results: (body.contact_ids as string[]).map((id) => ({
          contact_id: id,
          openers: ["Oi, Carla! Vi que a Clínica Sorriso abriu agenda aos sábados.", "Carla, uma ideia rápida para a Sorriso.", "Oi Carla, tudo bem?"],
        })),
        pending: [],
      }))
      .onFunction("outreach-send", (body) => {
        const contacts = (body.contacts as Array<{ contact_id: string }>) ?? [];
        if (body.action === "send_single") return { success: true, row_id: "row-1" };
        return { sent: contacts.length, failed: 0, skipped: 0, pending: [], results: contacts.map((c) => ({ contact_id: c.contact_id, success: true, row_id: `row-${c.contact_id}` })) };
      });

    await page.goto("/mensagens/compor");
    await expect(page.getByRole("heading", { name: "Compor abordagem" })).toBeVisible();

    await page.getByRole("checkbox", { name: "Marcar Carla Souza" }).click();
    await page.getByRole("button", { name: /Gerar mensagens para 1 contato/ }).click();

    await expect.poll(() => supa.callsTo("generate-opener").length).toBe(1);
    expect(supa.callsTo("generate-opener")[0].body).toMatchObject({ contact_ids: [CONTACT_OK], channel: "whatsapp" });

    const message = page.getByRole("textbox", { name: "Mensagem para Carla Souza" });
    await expect(message).toHaveValue(/Clínica Sorriso/);

    await page.getByRole("button", { name: /Enviar 1 mensagem/ }).click();
    await expect(page.getByText("Abordagem concluída")).toBeVisible();

    const sends = supa.callsTo("outreach-send");
    expect(sends).toHaveLength(1);
    expect(sends[0].body).toMatchObject({ origin: "compor", contacts: [{ contact_id: CONTACT_OK }] });
  });

  test("(d) contato em opt-out aparece barrado no Compor e não é enviado", async ({ loggedIn: page, supa }) => {
    // A tela de Compor está ganhando a lista de barrados (sendCompliance + ContactPicker.blocked)
    // em paralelo; hoje useComposeContacts ainda filtra o opt-out na consulta e ele nem aparece.

    supa.onFunction("outreach-send", (body) => {
      const contacts = (body.contacts as Array<{ contact_id: string }>) ?? [];
      return { sent: contacts.length, failed: 0, skipped: 0, pending: [], results: contacts.map((c) => ({ contact_id: c.contact_id, success: true })) };
    });

    await page.goto("/mensagens/compor");
    const barred = page.getByRole("checkbox", { name: /Otávio Saiu não pode receber: pediu para sair/ });
    await expect(barred).toBeVisible();
    await expect(barred).toBeDisabled();

    // "Marcar todos" só pega quem pode receber.
    await page.getByRole("checkbox", { name: "Marcar todos" }).click();
    await page.getByRole("button", { name: /Gerar mensagens para 1 contato/ }).click();
    await expect.poll(() => supa.callsTo("generate-opener").length).toBe(1);
    expect(supa.callsTo("generate-opener")[0].body.contact_ids).not.toContain(CONTACT_OPTOUT);

    for (const call of supa.callsTo("outreach-send")) {
      const ids = ((call.body.contacts as Array<{ contact_id: string }>) ?? []).map((c) => c.contact_id);
      expect(ids).not.toContain(CONTACT_OPTOUT);
    }
  });

  test("(d') opt-out nunca chega ao outreach-send pelo Compor", async ({ loggedIn: page, supa }) => {
    // Metade da jornada (d) que já vale hoje: o contato em opt-out não é oferecido para envio.
    await page.goto("/mensagens/compor");
    await expect(page.getByRole("checkbox", { name: "Marcar Carla Souza" })).toBeVisible();
    await expect(page.getByRole("checkbox", { name: "Marcar Otávio Saiu" })).toHaveCount(0);

    await page.getByRole("checkbox", { name: "Marcar todos" }).click();
    await page.getByRole("button", { name: /Gerar mensagens para 1 contato/ }).click();
    await expect.poll(() => supa.callsTo("generate-opener").length).toBe(1);
    expect(supa.callsTo("generate-opener")[0].body.contact_ids).toEqual([CONTACT_OK]);
  });

  test("(e) Cmd+K abre a paleta e navega para Campanhas", async ({ loggedIn: page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    await page.keyboard.press("ControlOrMeta+k");
    const palette = page.getByRole("dialog");
    await expect(palette).toBeVisible();
    await palette.getByPlaceholder("Para onde você quer ir?").fill("Campanhas");
    await palette.getByRole("option", { name: /^Campanhas/ }).first().click();

    await expect(page).toHaveURL(/\/campaigns$/);
    await expect(palette).toBeHidden();
  });
});

test.describe("Listas", () => {
  test("excluir várias listas de uma vez pelo seletor, mantendo os contatos", async ({ loggedIn: page, supa }) => {
    supa.db.contact_lists.push(
      { id: "00000000-0000-4000-8000-0000000000a2", name: "Hotéis Serra", source: "lead_search", created_at: new Date().toISOString() },
      { id: "00000000-0000-4000-8000-0000000000a3", name: "Pousadas Litoral", source: "lead_search", created_at: new Date().toISOString() },
    );
    const contactsBefore = supa.db.contacts.length;
    await page.goto("/contacts");

    await page.getByRole("button", { name: /Todas as listas/ }).click();
    await page.getByRole("checkbox", { name: "Selecionar lista Hotéis Serra" }).click();
    await page.getByRole("checkbox", { name: "Selecionar lista Pousadas Litoral" }).click();
    await page.getByRole("button", { name: "Excluir 2 listas" }).click();

    const dialog = page.getByRole("alertdialog");
    await expect(dialog.getByRole("heading", { name: "Excluir 2 listas?" })).toBeVisible();
    await expect(dialog).toContainText("Hotéis Serra, Pousadas Litoral");
    await dialog.getByRole("button", { name: "Excluir" }).click();

    await expect(page.getByText("2 listas excluídas")).toBeVisible();
    expect(supa.db.contact_lists.map((l) => l.name)).toEqual(["Clínicas Floripa"]);
    expect(supa.db.contacts.length).toBe(contactsBefore);
  });

  test("na lista: selecionar todos (todas as páginas) e mover para uma lista nova", async ({ loggedIn: page, supa }) => {
    // 30 contatos a mais: a lista passa a ter 32, em duas páginas de 25.
    for (let i = 0; i < 30; i++) {
      supa.db.contacts.push({
        id: `00000000-0000-4000-8000-0000000001${String(i).padStart(2, "0")}`, name: `Hotel ${i}`, phone: `55489888800${String(i).padStart(2, "0")}`,
        company: "", city: "", status: "novo", score: 0, tags: [], list_id: LIST_ID, is_blacklisted: false, custom_fields: {},
        created_at: new Date(Date.now() - i * 1000).toISOString(), updated_at: new Date().toISOString(),
      });
    }
    await page.goto(`/lists/${LIST_ID}`);

    await page.getByRole("checkbox", { name: "Selecionar todos desta página" }).click();
    const bar = page.getByRole("region", { name: "Ações em lote" });
    await expect(bar).toContainText("25 selecionados");
    await bar.getByRole("button", { name: "Selecionar os 32 contatos da lista" }).click();
    await expect(bar).toContainText("32 selecionados");

    await bar.getByRole("button", { name: "Mover para lista" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: "Mover 32 contatos" })).toBeVisible();
    await dialog.getByLabel("Lista de destino").click();
    await page.getByRole("option", { name: "Criar nova lista" }).click();
    await dialog.getByLabel("Nome da nova lista").fill("Hotéis Serra");
    await dialog.getByRole("button", { name: "Mover" }).click();

    await expect(page.getByText("32 contatos movidos para a lista Hotéis Serra")).toBeVisible();
    const created = supa.db.contact_lists.find((l) => l.name === "Hotéis Serra");
    expect(created).toBeTruthy();
    expect(supa.db.contacts.filter((c) => c.list_id === created!.id)).toHaveLength(32);
    expect(supa.db.contacts.filter((c) => c.list_id === LIST_ID)).toHaveLength(0);
  });

  test("em Contatos: selecionar todos e excluir de uma vez, com confirmação", async ({ loggedIn: page, supa }) => {
    await page.goto("/contacts");

    await page.getByRole("checkbox", { name: "Selecionar todos os contatos" }).click();
    const bar = page.getByRole("region", { name: "Ações em lote" });
    await expect(bar).toContainText("2 selecionados");
    await bar.getByRole("button", { name: "Excluir" }).click();

    const dialog = page.getByRole("alertdialog");
    await expect(dialog.getByRole("heading", { name: "Excluir 2 contatos?" })).toBeVisible();
    await expect(dialog).toContainText("não pode ser desfeita");
    expect(supa.db.contacts).toHaveLength(2);
    await dialog.getByRole("button", { name: "Excluir 2 contatos" }).click();

    await expect(page.getByText("2 contatos excluídos")).toBeVisible();
    expect(supa.db.contacts).toHaveLength(0);
    // A lista continua: só os contatos saem.
    expect(supa.db.contact_lists).toHaveLength(1);
  });

  test("na busca: selecionar todos os resultados e excluir tira da busca e da base", async ({ loggedIn: page, supa }) => {
    const search = supa.db.lead_searches[0];
    search.result_data = [
      { name: "Carla Souza", company: "Clínica Sorriso", phone: "5548999990001", _contact_id: CONTACT_OK },
      { name: "Otávio Saiu", company: "Odonto Sul", phone: "5548999990002", _contact_id: CONTACT_OPTOUT },
      { name: "Sem Empresa", phone: "5548999990003" },
    ];
    search.contacts_found = 3;
    await page.goto("/scraping");
    await page.getByText("Clínicas · Floripa").first().click();

    const bar = page.getByRole("region", { name: "Seleção do resultado" });
    await bar.getByRole("checkbox", { name: "Selecionar todos os contatos da busca" }).click();
    await expect(bar).toContainText("3 selecionados de 3");
    // Desmarca um: ele fica na busca e na base.
    await page.getByRole("checkbox", { name: "Selecionar os contatos de Odonto Sul" }).click();
    await expect(bar).toContainText("2 selecionados de 3");
    await bar.getByRole("button", { name: "Excluir" }).click();

    const dialog = page.getByRole("alertdialog");
    await expect(dialog.getByRole("heading", { name: "Excluir 2 contatos desta busca?" })).toBeVisible();
    await expect(dialog).toContainText("1 está gravado em Contatos");
    await dialog.getByRole("button", { name: "Excluir 2 contatos" }).click();

    await expect(page.getByText("2 contatos excluídos da busca e da base")).toBeVisible();
    expect(supa.db.contacts.map((c) => c.id)).toEqual([CONTACT_OPTOUT]);
    const after = supa.db.lead_searches[0];
    expect((after.result_data as Array<{ name: string }>).map((c) => c.name)).toEqual(["Otávio Saiu"]);
    expect(after.contacts_found).toBe(1);
  });
});
