import { describe, expect, it } from "vitest";
import { ALL_ENABLED, MODULE_KEYS, MODULES_VISIVEIS, NINA_VISIVEL, audienceModules, moduleStateFromRows, needsWhatsApp } from "./modules";
import { FAQ, GUIAS } from "@/content/ajuda";
import { NAV_GROUPS, filterNavGroups } from "./navigation";
import { buildSteps } from "@/components/onboarding/SetupWizard";

describe("módulos", () => {
  it("sem linha nenhuma, tudo ligado (banco antigo ou ambiente de teste)", () => {
    expect(moduleStateFromRows([])).toEqual(ALL_ENABLED);
    expect(moduleStateFromRows(undefined)).toEqual(ALL_ENABLED);
  });

  it("linha faltando cai no padrão do catálogo", () => {
    const s = moduleStateFromRows([{ key: "pipeline", enabled: false }]);
    expect(s.pipeline).toBe(false);
    expect(s.abordagem).toBe(false); // padrão da revisão: desligado
    expect(s.enriquecimento).toBe(true);
    expect(Object.keys(s).sort()).toEqual([...MODULE_KEYS].sort());
  });

  it("Nina fora da tela conta como desligada mesmo com o banco ligado, e some dos recursos e da ajuda", () => {
    const s = moduleStateFromRows([{ key: "entrega_nina", enabled: true }]);
    expect(s.entrega_nina).toBe(NINA_VISIVEL);
    expect(ALL_ENABLED.entrega_nina).toBe(NINA_VISIVEL);
    expect(MODULES_VISIVEIS.some((m) => m.key === "entrega_nina")).toBe(NINA_VISIVEL);
    expect(GUIAS.some((g) => g.slug === "nina")).toBe(NINA_VISIVEL);
    const textos = [...FAQ.flatMap((f) => [f.pergunta, f.resposta]), ...GUIAS.flatMap((g) => [g.titulo, g.resumo, ...g.passos, ...(g.notas ?? [])]), ...MODULES_VISIVEIS.flatMap((m) => [m.label, m.desc, m.requires, m.warning ?? ""])];
    // "Zernio" sozinha é o WhatsApp oficial pela Zernio (guia whatsapp-zernio), que fica na tela; o que some é a Nina.
    expect(textos.some((t) => /Nina/.test(t))).toBe(NINA_VISIVEL);
  });

  it("quem você prospecta liga os públicos", () => {
    expect(audienceModules("b2b")).toEqual({ b2b: true, b2c: false });
    expect(audienceModules("ambos")).toEqual({ b2b: true, b2c: true });
  });

  it("menu some com o recurso desligado e o grupo vazio desaparece", () => {
    const state = { ...ALL_ENABLED, abordagem: false, whatsapp_envio: false, validacao_whatsapp: false };
    const groups = filterNavGroups(NAV_GROUPS, state);
    const labels = groups.map((g) => g.label);
    expect(labels).not.toContain("Abordagem");
    expect(labels).not.toContain("Campanhas");
    expect(labels).not.toContain("Canais");
    const analises = groups.find((g) => g.label === "Análises")!;
    expect(analises.items.map((i) => i.path)).toEqual(["/analytics", "/export"]);
    expect(groups.find((g) => g.label === "Geral")!.items.map((i) => i.path)).toContain("/ajuda");
  });

  it("instâncias ficam enquanto qualquer uso de WhatsApp estiver ligado", () => {
    const state = { ...ALL_ENABLED, abordagem: false, whatsapp_envio: false, validacao_whatsapp: true };
    expect(needsWhatsApp(state)).toBe(true);
    expect(filterNavGroups(NAV_GROUPS, state).some((g) => g.items.some((i) => i.path === "/instances"))).toBe(true);
  });

  it("assistente só pede Evolution e e-mail quando os recursos estão ligados", () => {
    const minimo = { ...ALL_ENABLED, abordagem: false, whatsapp_envio: false, validacao_whatsapp: false, email: false, enriquecimento: false, entrega_nina: false };
    expect(buildSteps(minimo).map((s) => s.id)).toEqual(["workspace", "recursos", "sources", "equipe", "finish"]);
    expect(buildSteps(ALL_ENABLED).map((s) => s.id)).toEqual(["workspace", "recursos", "sources", "phone", "evolution", "instance", "email", "equipe", "finish"]);
    // Só a Nina ligada: a etapa do agente aparece, sem o número por QR code (que é da Evolution).
    expect(buildSteps({ ...minimo, entrega_nina: true }).map((s) => s.id)).toEqual(["workspace", "recursos", "sources", "evolution", "equipe", "finish"]);
    expect(buildSteps(ALL_ENABLED).find((s) => s.id === "evolution")?.title).toBe("Configuração do agente");
  });
});
