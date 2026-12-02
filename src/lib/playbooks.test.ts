import { describe, expect, it } from "vitest";
import { PLAYBOOKS, playbookById, playbookCadence } from "./playbooks";
import { CADENCE_TEMPLATES } from "@/components/followup/cadenceTemplates";
import { SCHEDULE_OPTIONS } from "./searchSchedule";

describe("playbooks: cadência e agendamento sugeridos", () => {
  it("mapeia cada playbook para o modelo de cadência e a repetição certos", () => {
    const map = Object.fromEntries(PLAYBOOKS.map((p) => [p.id, [p.cadence_template, p.schedule_minutes]]));
    expect(map).toEqual({
      "sdr-saas-mid-market": ["b2b_14d", null],
      "servicos-pme": ["b2b_14d", null],
      "clinica-estetica-local": ["b2c_curta", 60],
      "imobiliaria-corretor": ["b2c_curta", 30],
      infoprodutor: [null, 1440],
    });
  });

  it("todo modelo citado existe e tem o mesmo público do playbook", () => {
    for (const p of PLAYBOOKS) {
      const t = playbookCadence(p);
      if (!p.cadence_template) { expect(t).toBeUndefined(); continue; }
      expect(t, p.id).toBeDefined();
      expect(CADENCE_TEMPLATES).toContain(t);
      expect(t!.audience).toBe(p.audience);
    }
  });

  it("B2B não repete sozinho; toda repetição sugerida é uma opção da tela", () => {
    const options = SCHEDULE_OPTIONS.map((o) => o.minutes);
    for (const p of PLAYBOOKS) {
      if (p.audience === "b2b") expect(p.schedule_minutes, p.id).toBeNull();
      expect(options, p.id).toContain(p.schedule_minutes);
    }
  });

  it("playbookCadence devolve undefined para playbook sem cadência", () => {
    expect(playbookCadence(playbookById("infoprodutor")!)).toBeUndefined();
    expect(playbookCadence({ cadence_template: "b2b_14d" })?.name).toBe("Cadência B2B · 14 dias");
  });
});
