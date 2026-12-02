import { describe, expect, it } from "vitest";
import { explicarErro, mensagemErro } from "./erros";

describe("erros para a pessoa", () => {
  it("mensagem crua da API vira próximo passo em português", () => {
    expect(explicarErro(new Error("Failed to fetch"))).toMatch(/internet/);
    expect(explicarErro({ message: 'new row violates row-level security policy for table "contacts"' })).toMatch(/permissão/);
    expect(explicarErro(new Error("duplicate key value violates unique constraint"))).toMatch(/já existe/);
    expect(explicarErro(new Error("Edge Function returned a non-2xx status code"))).toMatch(/servidor/);
    expect(explicarErro(new Error("Invalid login credentials"))).toMatch(/Esqueci minha senha/);
  });

  it("texto técnico desconhecido cai no padrão; nunca aparece cru", () => {
    expect(explicarErro(new Error("column contacts.foo does not exist"))).toBe(explicarErro(undefined));
    expect(explicarErro(undefined)).toMatch(/Tente de novo/);
  });

  it("mensagem nossa em português passa como está", () => {
    expect(explicarErro(new Error("Conecte a Apollo em Configurações › Integrações."))).toBe("Conecte a Apollo em Configurações › Integrações.");
  });

  it("mensagem nossa que cita a chave não muda de sentido (R14)", () => {
    const falta = "Falta a chave da Apollo. Conecte em Configurações › Integrações.";
    expect(explicarErro(new Error(falta))).toBe(falta);
    expect(explicarErro(new Error("Invalid API key"))).toMatch(/não foi aceita/);
  });

  it("título diz o que não deu certo", () => {
    expect(mensagemErro("salvar o contato").title).toBe("Não deu para salvar o contato.");
  });
});
