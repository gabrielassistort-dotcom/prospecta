import { describe, expect, it } from "vitest";
import { applyProvaSocial, CADENCE_TEMPLATES, templateToSequence, templateToSteps } from "./cadenceTemplates";

const b2b = CADENCE_TEMPLATES.find((t) => t.id === "b2b_14d")!;
const b2c = CADENCE_TEMPLATES.find((t) => t.id === "b2c_curta")!;

describe("cadências prontas", () => {
  it("B2B: os dias somados pelos atrasos batem com D1, D3, D5, D7, D10 e D14", () => {
    let day = 1;
    const days = b2b.steps.map((s) => (day += s.delay_value));
    expect(days.map((d) => d - b2b.steps[0].delay_value)).toEqual(b2b.steps.map((s) => s.day));
    expect([...new Set(b2b.steps.map((s) => s.day))]).toEqual([1, 3, 5, 7, 10, 14]);
  });

  it("B2B: no máximo 1 toque automático (WhatsApp/e-mail) por dia", () => {
    const perDay = new Map<number, number>();
    for (const s of b2b.steps) if (s.channel === "whatsapp" || s.channel === "email") perDay.set(s.day, (perDay.get(s.day) || 0) + 1);
    expect(Math.max(...perDay.values())).toBe(1);
  });

  it("B2B: e-mail tem assunto e o último leva o link de saída; janela de dias úteis 8h–18h", () => {
    expect(b2b.steps.filter((s) => s.channel === "email").every((s) => !!s.subject)).toBe(true);
    expect(b2b.steps.at(-1)?.content).toContain("{{link_saida}}");
    expect(b2b.send_window).toEqual({ days: [true, true, true, true, true, false, false], start: "08:00", end: "18:00" });
  });

  it("B2C: D0, D+2, D+5 das 10h às 19h", () => {
    expect(b2c.steps.map((s) => s.day)).toEqual([0, 2, 5]);
    expect([b2c.send_window.start, b2c.send_window.end]).toEqual(["10:00", "19:00"]);
  });

  it("vira rascunho com matrícula manual, encerra ao responder e guarda o público", () => {
    const seq = templateToSequence(b2b);
    expect(seq.status).toBe("draft");
    expect(seq.on_reply_behavior).toBe("cancel");
    expect(seq.trigger_config).toEqual({ audience: "b2b", template: "b2b_14d" });
    const steps = templateToSteps(b2b);
    expect(steps.map((s) => s.position)).toEqual(steps.map((_, i) => i));
    expect(steps[0]).toMatchObject({ channel: "linkedin_task", subject: "Enviar convite no LinkedIn" });
  });

  it("abertura é escrita pela IA com o resumo da empresa e o gatilho; sem prova social inventada", () => {
    for (const t of [b2b, b2c]) {
      const first = templateToSteps(t)[t.id === "b2b_14d" ? 1 : 0];
      expect(first.content_type).toBe("ai_prompt");
      expect(first.content).toContain("{{resumo_empresa}}");
      expect(first.content).toContain("{{gatilho}}");
      const all = t.steps.map((s) => s.content).join(" ");
      expect(all).not.toMatch(/dobro|cliente do mesmo setor|resultado de quem fez/);
    }
  });

  it("prova social: entra o texto do usuário; vazia, a frase sai sem deixar o marcador", () => {
    const withProof = templateToSteps(b2c, { provaSocial: "A Clínica Sorriso agenda com a gente." });
    expect(withProof[1].content).toContain("A Clínica Sorriso agenda com a gente.");
    const without = templateToSteps(b2c);
    expect(without.map((s) => s.content).join(" ")).not.toContain("{{prova_social}}");
    expect(without[1].content).toBe("{{primeiro_nome}}, passando de novo por aqui. Quer que eu reserve um horário para você?");
    expect(without[0].content).not.toMatch(/Prova social que pode citar/);
    expect(applyProvaSocial("A\n\n{{prova_social}}\n\nB")).toBe("A\n\nB");
  });
});
