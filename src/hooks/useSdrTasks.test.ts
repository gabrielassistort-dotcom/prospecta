import { describe, expect, it, vi } from "vitest";

// Só as funções puras: o cliente do Supabase não sobe sem as variáveis de ambiente.
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import {
  defaultOutcome, groupTasks, outcomeLabel, outcomesFor, SUPPRESS_OUTCOMES, taskBucket, taskMessage, taskProfileUrl, taskTelHref, type SdrTask,
} from "./useSdrTasks";

const NOW = new Date(2026, 9, 21, 11, 0); // 21/10/2026 11h, hora local

function task(over: Partial<SdrTask>): SdrTask {
  return {
    id: "t", contact_id: "c", enrollment_id: null, type: "call", title: "Ligar", body: "", due_at: NOW.toISOString(),
    status: "open", outcome: null, owner_id: null, created_at: NOW.toISOString(), contacts: null, ...over,
  };
}

describe("tarefas do SDR", () => {
  it("separa atrasadas, hoje e próximas pelo dia local", () => {
    expect(taskBucket(new Date(2026, 9, 20, 17, 0).toISOString(), NOW)).toBe("overdue");
    expect(taskBucket(new Date(2026, 9, 21, 8, 0).toISOString(), NOW)).toBe("today");
    expect(taskBucket(new Date(2026, 9, 21, 23, 59).toISOString(), NOW)).toBe("today");
    expect(taskBucket(new Date(2026, 9, 22, 8, 0).toISOString(), NOW)).toBe("upcoming");
    const g = groupTasks([task({ id: "a", due_at: new Date(2026, 9, 19).toISOString() }), task({ id: "b" })], NOW);
    expect(g.overdue.map((t) => t.id)).toEqual(["a"]);
    expect(g.today.map((t) => t.id)).toEqual(["b"]);
  });

  it("copia só a mensagem, sem a linha do atalho", () => {
    expect(taskMessage("Oi Ana\n\nPerfil: https://linkedin.com/in/ana")).toBe("Oi Ana");
    expect(taskMessage("Roteiro\n\nTelefone: +5511987654321")).toBe("Roteiro");
  });

  it("perfil só abre http(s); telefone vira tel: com DDI", () => {
    const li = task({ type: "linkedin_connect", contacts: { id: "c", name: "Ana", phone: "", company: null, custom_fields: { linkedin: "linkedin.com/in/ana" } } });
    expect(taskProfileUrl(li)).toBe("https://linkedin.com/in/ana");
    const bad = task({ type: "linkedin_message", contacts: { id: "c", name: "Ana", phone: "", company: null, custom_fields: { linkedin: "javascript:alert(1)" } } });
    expect(taskProfileUrl(bad)).toBeNull();
    const ig = task({ type: "instagram_dm", contacts: { id: "c", name: "Ana", phone: "", company: null, custom_fields: { instagram: "@ana" } } });
    expect(taskProfileUrl(ig)).toBe("https://instagram.com/ana");
    expect(taskTelHref(task({ contacts: { id: "c", name: "A", phone: "(11) 98765-4321", company: null, custom_fields: null } }))).toBe("tel:+5511987654321");
    expect(taskTelHref(task({ contacts: { id: "c", name: "A", phone: "5511987654321", company: null, custom_fields: null } }))).toBe("tel:+5511987654321");
  });

  it("DM do Instagram e mensagem no LinkedIn concluem com 'feito' por padrão", () => {
    expect(defaultOutcome("instagram_dm")).toBe("feito");
    expect(defaultOutcome("linkedin_message")).toBe("feito");
    expect(defaultOutcome("call")).toBeNull();
    expect(outcomesFor("instagram_dm")[0]).toBe("feito");
    expect(outcomesFor("call")).not.toContain("feito");
    expect(outcomeLabel("call", "conectou")).toBe("Atendeu");
    expect(outcomeLabel("instagram_dm", "feito")).toBe("Feito, sem resposta ainda");
  });

  it("só número errado pede a supressão na tela; pediu para sair o banco já suprime", () => {
    expect(SUPPRESS_OUTCOMES.numero_errado).toBeDefined();
    expect(SUPPRESS_OUTCOMES.pediu_sair).toBeUndefined();
  });
});
