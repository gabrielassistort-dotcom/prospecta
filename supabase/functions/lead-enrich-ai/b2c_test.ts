import { assertEquals } from "jsr:@std/assert@1";
import { bumpIcpRemoved, bumpPhoneReport, searchAudience, splitBusinessProfiles } from "../_shared/b2c_profiles.ts";

Deno.test("busca B2C descarta perfil comercial do Instagram; B2B e público desconhecido mantêm", () => {
  const leads = [
    { name: "Bia", custom_fields: { followers: 300 } },
    { name: "Studio Unhas", custom_fields: { is_business: true } },
    { name: "Loja", is_business: true },
  ];
  const b2c = splitBusinessProfiles(leads, "b2c");
  assertEquals(b2c.kept.map((c) => c.name), ["Bia"]);
  assertEquals(b2c.dropped.map((c) => c.name), ["Studio Unhas", "Loja"]);
  assertEquals(splitBusinessProfiles(leads, "b2b").dropped.length, 0);
  assertEquals(splitBusinessProfiles(leads, null).kept.length, 3);
});

Deno.test("público da busca vem do config ou da coluna", () => {
  assertEquals(searchAudience({ config: { audience: "B2C" } }), "b2c");
  assertEquals(searchAudience({ audience: "b2c", config: {} }), "b2c");
  assertEquals(searchAudience({ config: { audience: "x" } }), null);
  assertEquals(searchAudience(null), null);
});

Deno.test("descartados somam em icp_removed do relatório da busca", () => {
  assertEquals(bumpIcpRemoved([{ source: "instagram_followers", found: 40, error: null, icp_removed: 2 }], 3, "instagram_followers")[0].icp_removed, 5);
  assertEquals(bumpIcpRemoved(null, 2, "instagram"), [{ source: "instagram", found: 0, error: null, icp_removed: 2 }]);
  const same = [{ source: "x", found: 1, error: null }];
  assertEquals(bumpIcpRemoved(same, 0, "x"), same);
});

Deno.test("bumpPhoneReport soma consultas e achados por lote e guarda o motivo", () => {
  const first = bumpPhoneReport([{ source: "crustdata", found: 10, error: null }], { lookups: 5, found: 0, note: "crustdata: Sem créditos no provedor." }, "crustdata");
  const second = bumpPhoneReport(first, { lookups: 5, found: 1 }, "crustdata");
  assertEquals(second[0].phone_lookups, 10);
  assertEquals(second[0].phone_found, 1);
  assertEquals(second[0].phone_note, "crustdata: Sem créditos no provedor.");
  assertEquals(bumpPhoneReport(second, { missing: 9 }, "crustdata")[0].phone_missing, 9);
  assertEquals(bumpPhoneReport(null, { found: 2 }, "apollo")[0].source, "apollo");
});
