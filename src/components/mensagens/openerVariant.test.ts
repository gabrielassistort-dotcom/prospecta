import { describe, expect, it } from "vitest";
import { buildSendContacts, nextVariant, variantAt } from "./openerVariant";

const choice = { openers: ["Oi A", "Oi B", "Oi C"], variants: ["A", "B", "C"] };

describe("variante da abertura no Compor", () => {
  it("variantAt usa o rótulo do servidor e cai para A/B/C pela posição", () => {
    expect(variantAt(choice, 1)).toBe("B");
    expect(variantAt({ openers: ["x", "y"] }, 1)).toBe("B");
    expect(variantAt({ openers: ["x"], variants: [" "] }, 0)).toBe("A");
    expect(variantAt(choice, 3)).toBeUndefined();
    expect(variantAt(undefined, 0)).toBeUndefined();
  });

  it("escolher uma sugestão troca a variante; editar o texto mantém a de origem", () => {
    const picked = nextVariant("A", "Oi B", choice);
    expect(picked).toBe("B");
    expect(nextVariant(picked, "Oi B, tudo bem? (editado)", choice)).toBe("B");
    expect(nextVariant(undefined, "texto meu", choice)).toBeUndefined();
    expect(nextVariant(undefined, "texto meu", undefined)).toBeUndefined();
  });

  it("buildSendContacts manda opener_variant por contato e apara o texto", () => {
    const body = buildSendContacts(["c1", "c2"], { c1: "  Oi B editado ", c2: "escrito à mão" }, { c1: "B" });
    expect(body).toEqual([
      { contact_id: "c1", text: "Oi B editado", opener_variant: "B" },
      { contact_id: "c2", text: "escrito à mão" },
    ]);
  });
});
