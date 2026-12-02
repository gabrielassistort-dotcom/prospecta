import { describe, expect, it } from "vitest";
import { channelCountLabel, channelKey, channelTags, phoneToSave, selectForAllChannels, selectForChannel } from "./listChannels";

const leads = [
  { name: "Mariana", phone: "+55 (11) 98888-0001", email: "Mariana@Hotel.com.br", company_phone: "1133334444" },
  { name: "Rafael", phone: "", email: "rafael@pousada.com.br", company_phone: "1233334444" },
  { name: "Camila", phone: "", email: "", company_phone: "1233334444" },
  { name: "Bruno", phone: "", email: "", company_phone: "" },
  { name: "Mariana C.", phone: "5511988880001", email: "mariana@hotel.com.br" },
  { name: "Lucas", whatsapp_site: "https://wa.me/5511966660005", email: "sem-arroba" },
];

describe("canal da lista", () => {
  it("e-mail: entra quem tem e-mail válido, sem repetir endereço", () => {
    const { items, duplicates } = selectForChannel(leads, "email");
    expect(items.map((l) => l.name)).toEqual(["Mariana", "Rafael"]);
    expect(duplicates).toBe(1);
  });

  it("ligação: telefone pessoal ou da empresa; dois decisores com o mesmo fixo continuam dois", () => {
    const { items } = selectForChannel(leads, "ligacao");
    expect(items.map((l) => l.name)).toEqual(["Mariana", "Rafael", "Camila", "Lucas"]);
    expect(channelKey(leads[1], "ligacao")).not.toBe(channelKey(leads[2], "ligacao"));
    // O fixo da empresa não vira o telefone da pessoa: fica só no campo da empresa.
    expect(phoneToSave(leads[1], "ligacao")).toBe("");
    expect(phoneToSave(leads[0], "ligacao")).toBe("5511988880001");
  });

  it("whatsapp: mesmo comportamento de antes (melhor número, sem repetir)", () => {
    const { items, duplicates } = selectForChannel(leads, "whatsapp");
    expect(items.map((l) => l.name)).toEqual(["Mariana", "Rafael", "Lucas"]);
    expect(duplicates).toBe(2);
    expect(phoneToSave(leads[5], "whatsapp")).toBe("5511966660005");
  });

  it("em repetição fica o registro mais completo", () => {
    const quality = (l: { name?: string | null }) => (l.name || "").length;
    expect(selectForChannel(leads, "email", quality).items[0].name).toBe("Mariana C.");
  });

  it("textos e etiquetas por canal", () => {
    expect(channelCountLabel("email", 1)).toBe("1 e-mail único");
    expect(channelCountLabel("ligacao", 4)).toBe("4 contatos com telefone");
    expect(channelCountLabel("whatsapp", 3)).toBe("3 números únicos");
    expect(channelTags("whatsapp", false)).toEqual(["lead-search"]);
    expect(channelTags("whatsapp", true)).toEqual(["lead-search", "whatsapp-validated"]);
    expect(channelTags("ligacao", false)).toEqual(["lead-search", "ligacao"]);
  });

  it("todos os canais: uma lista só, cada pessoa uma vez, com telefone e e-mail juntos", () => {
    const { items, duplicates, withPhone, withEmail } = selectForAllChannels(leads);
    // Bruno não tem dado de canal nenhum; "Mariana C." é a Mariana de novo (mesmo número e mesmo e-mail).
    expect(items.map((i) => i.lead.name)).toEqual(["Mariana", "Rafael", "Camila", "Lucas"]);
    expect(duplicates).toBe(1);
    expect(withPhone).toBe(3);
    expect(withEmail).toBe(2);
    // Rafael só tem e-mail próprio e fica com o fixo da empresa; Camila, da mesma empresa, não repete o número.
    expect(items.map((i) => i.phone)).toEqual(["5511988880001", "1233334444", "", "5511966660005"]);
  });

  it("todos os canais: a repetição mais completa vence sem perder o telefone da outra", () => {
    const twice = [
      { name: "Ana", phone: "11977770000", email: "ana@hotel.com.br" },
      { name: "Ana Souza", phone: "", email: "ANA@hotel.com.br" },
    ];
    const { items } = selectForAllChannels(twice, (l) => (l.name || "").length);
    expect(items).toHaveLength(1);
    expect(items[0].lead.name).toBe("Ana Souza");
    expect(items[0].phone).toBe("11977770000");
  });

  it("todos os canais: texto e etiqueta", () => {
    expect(channelCountLabel("todos", 1)).toBe("1 contato");
    expect(channelCountLabel("todos", 6)).toBe("6 contatos");
    expect(channelTags("todos", false)).toEqual(["lead-search"]);
  });
});
