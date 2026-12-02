import { describe, expect, it } from "vitest";
import { chatSearchParams } from "./chatSearch";
import { playbookById } from "@/lib/playbooks";

const pending = { name: "Imóveis · Floripa", source: "facebook_groups", config: { audience: "b2c" as const, query: "apartamento" } };

describe("chat da busca: playbook escolhido", () => {
  it("leva a repetição sugerida do playbook para a busca criada", () => {
    const params = chatSearchParams(pending, playbookById("imobiliaria-corretor")!);
    expect(params).toMatchObject({ name: "Imóveis · Floripa", source: "facebook_groups", audience: "b2c", autoExecute: true, scheduleMinutes: 30 });
    expect(params.target_list_id).toBeNull();
  });

  it("sem playbook, ou playbook B2B sem repetição, roda uma vez", () => {
    expect(chatSearchParams(pending, null).scheduleMinutes).toBeNull();
    expect(chatSearchParams({ ...pending, config: {} }, playbookById("sdr-saas-mid-market")!)).toMatchObject({ audience: "b2b", scheduleMinutes: null });
  });

  it("mantém a lista de destino que a IA escolheu", () => {
    expect(chatSearchParams({ ...pending, target_list_id: "l1" }, null).target_list_id).toBe("l1");
  });
});
