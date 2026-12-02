import { test, expect } from "./fixtures/supabase-mock";

// WhatsApp oficial pela Zernio, na tela de Instâncias: chave da conta, Profile ID quando a conta tem mais de um
// número, cadastro incorporado da Meta (ida e volta) e o gerenciamento do número (conferir, desconectar, reconectar).
// A function zernio-whatsapp é simulada; a "Zernio" devolve o app para /instances como a de verdade faria.

const PROFILE_A = "65f1c0a2b3d4e5f60718293a";
const PROFILE_B = "65f1c0a2b3d4e5f60718293b";
const ACCOUNT_A = "65f1c0a2b3d4e5f6071829aa";
const ACCOUNT_B = "65f1c0a2b3d4e5f6071829bb";
const ACCOUNT_NEW = "65f1c0a2b3d4e5f6071829cc";
const ZERNIO_INSTANCE = "00000000-0000-4000-8000-0000000000c1";

const overview = (profileId: string | null) => ({
  ok: true,
  profiles: [
    { id: PROFILE_A, name: "Comercial", is_default: true, account_count: 1, whatsapp_numbers: ["+5548999990011"] },
    { id: PROFILE_B, name: "Suporte", is_default: false, account_count: 1, whatsapp_numbers: ["+5548999990022"] },
  ],
  accounts: [
    { account_id: ACCOUNT_A, profile_id: PROFILE_A, profile_name: "Comercial", username: "+5548999990011", display_name: "Acme Comercial", needs_reconnection: false, instance_id: null },
    { account_id: ACCOUNT_B, profile_id: PROFILE_B, profile_name: "Suporte", username: "+5548999990022", display_name: "Acme Suporte", needs_reconnection: false, instance_id: null },
  ],
  profile_id: profileId,
  needs_profile: profileId === null,
  instances: [],
});

test.describe("WhatsApp oficial (Zernio)", () => {
  test("chave, Profile ID com dois números, cadastro da Meta e volta registrando o número", async ({ loggedIn: page, supa }) => {
    let profileId: string | null = null;
    let keySaved = false;
    supa.onRpc("app_secret_status", () => (keySaved ? [{ key: "zernio_api_key", configured: true, hint: "9f3a", updated_at: new Date().toISOString() }] : []));
    supa.onFunction("zernio-whatsapp", (body) => {
      switch (body.action) {
        case "save_key":
          keySaved = true;
          return { ...overview(profileId), message: "Chave da Zernio reconhecida (Viver de IA).", account: "Viver de IA" };
        case "overview":
          return overview(profileId);
        case "set_profile":
          profileId = String(body.profile_id);
          return { ok: true, profile_id: profileId, message: "Perfil da Zernio escolhido." };
        case "connect_url": {
          // A Zernio abriria o cadastro da Meta; aqui ela já "termina" e devolve para o app.
          const back = new URL(String(body.redirect_url));
          back.searchParams.set("connected", "whatsapp");
          back.searchParams.set("profileId", String(profileId));
          back.searchParams.set("accountId", ACCOUNT_NEW);
          back.searchParams.set("username", "+5548999990033");
          return { ok: true, auth_url: back.toString(), profile_id: profileId };
        }
        case "register":
          supa.db.whatsapp_instances.push({
            id: ZERNIO_INSTANCE, name: "Acme Novo (oficial)", instance_name: `zernio-${ACCOUNT_NEW}`, provider_type: "zernio",
            instance_id_external: ACCOUNT_NEW, status: "connected", phone_number: "+5548999990033", is_active: true, is_default: false,
            created_at: new Date().toISOString(), metadata: { zernio_profile_id: profileId, quality_rating: "GREEN" },
          });
          return { ok: true, status: "connected", message: "WhatsApp oficial conectado: +5548999990033." };
        default:
          return { ok: false, message: `ação inesperada: ${String(body.action)}` };
      }
    });

    await page.goto("/instances");
    await page.getByRole("button", { name: "WhatsApp oficial" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("Chave da API da Zernio")).toBeVisible();
    // Sem chave ainda: nem perfil nem botão de conectar.
    await expect(dialog.getByText("Perfil da Zernio")).toHaveCount(0);

    await dialog.getByLabel("Chave da Zernio").fill("sk_" + "9f3a".repeat(16));
    await dialog.getByRole("button", { name: "Salvar e reconhecer" }).click();
    await expect(page.getByText("Chave da Zernio reconhecida (Viver de IA).")).toBeVisible();
    expect(supa.callsTo("zernio-whatsapp")[0].body).toMatchObject({ action: "save_key", api_key: "sk_" + "9f3a".repeat(16) });
    await expect(dialog.getByText(/2 números de WhatsApp na conta/)).toBeVisible();

    // Dois números na conta Zernio: o app pede o Profile ID e lista os perfis para preencher.
    await expect(dialog.getByText(/Informe o Profile ID/)).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Conectar WhatsApp pela Meta" })).toBeDisabled();
    await dialog.getByRole("button", { name: /Suporte/ }).click();
    await expect(dialog.getByLabel("Profile ID")).toHaveValue(PROFILE_B);
    await dialog.getByRole("button", { name: "Usar este perfil" }).click();
    await expect(page.getByText("Perfil da Zernio escolhido.").first()).toBeVisible();
    expect(supa.callsTo("zernio-whatsapp").find((c) => c.body.action === "set_profile")?.body).toMatchObject({ profile_id: PROFILE_B });

    // Perfil escolhido: só o número dele aparece para registrar, e o cadastro da Meta pode abrir.
    await expect(dialog.getByText("Suporte", { exact: true })).toBeVisible();
    await expect(dialog.getByText("+5548999990022").first()).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Registrar aqui" })).toHaveCount(1);
    await expect(dialog.getByText("+5548999990011")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Conectar WhatsApp pela Meta" }).click();

    // A volta cai em /instances: o app registra o número, limpa a URL e mostra a instância.
    await expect(page.getByText("WhatsApp oficial conectado: +5548999990033.")).toBeVisible();
    await expect.poll(() => page.url()).not.toContain("connected=");
    const connect = supa.callsTo("zernio-whatsapp").find((c) => c.body.action === "connect_url");
    expect(String(connect?.body.redirect_url)).toMatch(/^http:\/\/localhost:\d+\/instances$/);
    expect(supa.callsTo("zernio-whatsapp").find((c) => c.body.action === "register")?.body).toMatchObject({ account_id: ACCOUNT_NEW, profile_id: PROFILE_B });
    await expect(page.getByText("Acme Novo (oficial)")).toBeVisible();
    await expect(page.getByText("API oficial (Meta via Zernio)")).toBeVisible();
    await expect(page.getByText("qualidade alta")).toBeVisible();
  });

  test("volta do cadastro com erro mostra o motivo e reabre o diálogo", async ({ loggedIn: page, supa }) => {
    supa.onRpc("app_secret_status", () => [{ key: "zernio_api_key", configured: true, hint: "9f3a", updated_at: new Date().toISOString() }]);
    supa.onFunction("zernio-whatsapp", (body) => (body.action === "overview" ? overview(PROFILE_B) : { ok: false, message: "não esperado" }));
    await page.goto("/instances?error=connection_cancelled&platform=whatsapp");
    await expect(page.getByText(/cancelado antes de terminar/)).toBeVisible();
    await expect(page.getByRole("dialog").getByText("Chave da API da Zernio")).toBeVisible();
    await expect.poll(() => page.url()).not.toContain("error=");
    expect(supa.callsTo("zernio-whatsapp").some((c) => c.body.action === "register")).toBe(false);
  });

  test("menu do número oficial: conferir, desconectar com confirmação e reconectar", async ({ loggedIn: page, supa }) => {
    supa.db.whatsapp_instances.push({
      id: ZERNIO_INSTANCE, name: "Acme (oficial)", instance_name: `zernio-${ACCOUNT_A}`, provider_type: "zernio", instance_id_external: ACCOUNT_A,
      status: "connected", phone_number: "+5548999990011", is_active: true, is_default: false, created_at: new Date().toISOString(), metadata: { zernio_profile_id: PROFILE_A },
    });
    supa.onFunction("zernio-whatsapp", (body) => {
      const row = supa.db.whatsapp_instances.find((i) => i.id === ZERNIO_INSTANCE)!;
      if (body.action === "status") return { ok: true, results: [{ id: ZERNIO_INSTANCE, status: "connected" }], message: "Número conectado na Meta." };
      if (body.action === "disconnect") { row.status = "disconnected"; row.metadata = { ...(row.metadata as object), disconnect_reason: "Desconectado pelo app." }; return { ok: true, message: "+5548999990011 desconectado da Zernio. Para voltar a enviar, clique em Reconectar." }; }
      if (body.action === "connect_url") return { ok: true, auth_url: `${String(body.redirect_url)}?connected=whatsapp&profileId=${PROFILE_A}&accountId=${ACCOUNT_A}&username=%2B5548999990011`, profile_id: PROFILE_A, reconnect: true };
      if (body.action === "register") { row.status = "connected"; return { ok: true, status: "connected", message: "WhatsApp oficial conectado: +5548999990011." }; }
      return { ok: false, message: `ação inesperada: ${String(body.action)}` };
    });

    await page.goto("/instances");
    const card = page.locator(".glass-card", { hasText: "Acme (oficial)" });
    await expect(card.getByText("conectado", { exact: true })).toBeVisible();
    // Opções da Evolution não aparecem no número oficial.
    await card.getByRole("button", { name: "Ações da instância" }).click();
    await expect(page.getByRole("menuitem", { name: "Conectar via QR Code" })).toHaveCount(0);
    await expect(page.getByRole("menuitem", { name: /Reconfigurar webhook/ })).toHaveCount(0);
    await page.getByRole("menuitem", { name: "Conferir na Meta" }).click();
    await expect(page.getByText("Número conectado na Meta.")).toBeVisible();
    expect(supa.callsTo("zernio-whatsapp").at(-1)?.body).toMatchObject({ action: "status", instance_id: ZERNIO_INSTANCE });

    await card.getByRole("button", { name: "Ações da instância" }).click();
    await page.getByRole("menuitem", { name: "Desconectar" }).click();
    await expect(page.getByRole("alertdialog").getByText("Desconectar o número oficial?")).toBeVisible();
    await page.getByRole("alertdialog").getByRole("button", { name: "Desconectar" }).click();
    await expect(page.getByText(/desconectado da Zernio/)).toBeVisible();
    await expect(card.getByText("desconectado", { exact: true })).toBeVisible();
    await expect(card.getByText("Desconectado pelo app.")).toBeVisible();

    await card.getByRole("button", { name: "Ações da instância" }).click();
    await expect(page.getByRole("menuitem", { name: "Desconectar" })).toHaveCount(0);
    await page.getByRole("menuitem", { name: /Reconectar/ }).click();
    await expect(page.getByText("WhatsApp oficial conectado: +5548999990011.")).toBeVisible();
    const reconnect = supa.callsTo("zernio-whatsapp").find((c) => c.body.action === "connect_url");
    expect(reconnect?.body).toMatchObject({ instance_id: ZERNIO_INSTANCE });
    await expect(card.getByText("conectado", { exact: true })).toBeVisible();
  });
});
