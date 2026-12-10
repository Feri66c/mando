// Revisión completa del 10/12/2026 (pieza 49): avisos de reloj coherentes con el candado de la planificación.
// Cada prueba corre dentro de una transacción que se deshace al final. Se corre con `npm run test:db`.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";

const EVENT = "00000000-0000-0000-0000-0000000000e1";
const ITEM = { montaje: "00000000-0000-0000-0000-0000000000d1", puertas: "00000000-0000-0000-0000-0000000000d3" };
const PRODUCER = "00000000-0000-0000-0000-0000000000a1";

type Q = (sql: string, params?: unknown[]) => Promise<pg.QueryResult>;
let db: pg.Client;
beforeAll(async () => {
  db = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
  await db.connect();
});
afterAll(async () => {
  await db?.end();
});

async function scenario(fn: (s: { admin: Q; producer: Q }) => Promise<void>) {
  await db.query("begin");
  const admin: Q = async (sql, params) => {
    await db.query("reset role");
    return db.query(sql, params);
  };
  const producer: Q = async (sql, params) => {
    await db.query("set local role authenticated");
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: PRODUCER, role: "authenticated" })]);
    const r = await db.query(sql, params);
    await db.query("reset role");
    return r;
  };
  try {
    await fn({ admin, producer });
  } finally {
    await db.query("rollback");
  }
}

const delayed = async (admin: Q) =>
  (await admin("select entity_id from alerts where event_id = $1 and rule_key = 'actividad_retrasada' and status <> 'resolved'", [EVENT])).rows.map((r) => r.entity_id);

describe("Avisos de retraso y candado de la planificación", () => {
  it("con la planificación incompleta, una pieza clave atrasada no enciende «no ha empezado»; una pieza común sí", async () => {
    await scenario(async ({ admin, producer }) => {
      await admin("update events set planning_gate = true where id = $1", [EVENT]);
      expect((await admin("select public._planning_missing($1) as m", [EVENT])).rows[0].m).not.toBeNull();
      await admin("update route_items set current_start = now() - interval '1 hour' where id = any($1::uuid[])", [[ITEM.montaje, ITEM.puertas]]);
      await producer("select public.evaluate_clock_rules($1)", [EVENT]);
      const ids = await delayed(admin);
      expect(ids).toContain(ITEM.montaje);
      expect(ids).not.toContain(ITEM.puertas);
    });
  });

  it("sin candado la pieza clave atrasada sí avisa", async () => {
    await scenario(async ({ admin, producer }) => {
      await admin("update events set planning_gate = false where id = $1", [EVENT]);
      await admin("update route_items set current_start = now() - interval '1 hour' where id = $1", [ITEM.puertas]);
      expect((await admin("select public._planning_missing($1) as m", [EVENT])).rows[0].m).toBeNull();
      await producer("select public.evaluate_clock_rules($1)", [EVENT]);
      expect(await delayed(admin)).toContain(ITEM.puertas);
    });
  });
});
