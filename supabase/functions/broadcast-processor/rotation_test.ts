import { assertEquals } from "jsr:@std/assert@1";
import { instancePool, pickInstance } from "./rotation.ts";

Deno.test("instancePool: principal primeiro e a rotação depois, sem repetir", () => {
  assertEquals(instancePool({ instance_id: "a", rotation_strategy: "single", instance_ids: ["b"] }), ["a"]);
  assertEquals(instancePool({ instance_id: "a", rotation_strategy: "roundrobin", instance_ids: ["b", "a", "c", "b"] }), ["a", "b", "c"]);
  assertEquals(instancePool({ instance_id: null, rotation_strategy: "random", instance_ids: ["b"] }), ["b"]);
  assertEquals(instancePool({ instance_id: "a" }), ["a"]);
  assertEquals(instancePool({}), []);
});

Deno.test("pickInstance pula o número barrado e devolve null quando todos estão barrados", () => {
  const pool = ["a", "b", "c"];
  assertEquals(pickInstance(pool, new Set()), "a");
  assertEquals(pickInstance(pool, new Set(["a"])), "b");
  assertEquals(pickInstance(pool, new Set(["a", "b"])), "c");
  assertEquals(pickInstance(pool, new Set(pool)), null);
  assertEquals(pickInstance([], new Set()), null);
});
