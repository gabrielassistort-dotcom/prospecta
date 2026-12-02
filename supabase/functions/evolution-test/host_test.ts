import { assertEquals } from "jsr:@std/assert@1";
import { isPrivateHost } from "./host.ts";

Deno.test("recusa endereço interno e aceita o público", () => {
  for (const u of ["http://localhost:8080", "http://127.0.0.1", "http://10.0.0.5", "http://192.168.1.10", "http://172.20.0.1",
    "http://169.254.169.254/latest", "http://[::1]:80", "http://metadata.google.internal"]) assertEquals(isPrivateHost(u), true, u);
  for (const u of ["https://evolution.minhaempresa.com.br", "http://203.0.113.10:8080"]) assertEquals(isPrivateHost(u), false, u);
});
