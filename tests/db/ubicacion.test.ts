// Migración 40 · Asistente de ubicación (decisión 133): la ficha de zona del lugar se guarda en el evento y queda en la bitácora.
// Cada prueba corre en una transacción que se deshace al final. Se corre con `npm run test:db`.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";

const EVENT = "00000000-0000-0000-0000-0000000000e1";
const USERS = {
  producer: "00000000-0000-0000-0000-0000000000a1",
  backend: "00000000-0000-0000-0000-0000000000a2",
  viewer: "00000000-0000-0000-0000-0000000000a3",
  outsider: "00000000-0000-0000-0000-000000009903",
} as const;

const SET = "select public.set_event_zone_sheet($1, $2::jsonb)";
const SHEET = { lugar: "Parque de la Exposición", resumen: "Zona de tráfico pesado de 6 a 8 PM.", avenidas: ["Av. 28 de Julio"] };

type Q = (sql: string, params?: unknown[]) => Promise<pg.QueryResult>;
let db: pg.Client;

beforeAll(async () => {
  db = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
  await db.connect();
});
afterAll(async () => {
  await db?.end();
});

async function scenario<T>(fn: (s: { admin: Q; asUser: (userId: string) => Q }) => Promise<T>): Promise<T> {
  await db.query("begin");
  const admin: Q = async (sql, params) => {
    await db.query("reset role");
    return db.query(sql, params);
  };
  const asUser = (userId: string): Q => async (sql, params) => {
    await db.query("set local role authenticated");
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: userId, role: "authenticated" })]);
    const result = await db.query(sql, params);
    await db.query("reset role");
    return result;
  };
  try {
    return await fn({ admin, asUser });
  } finally {
    await db.query("rollback");
  }
}

async function errorOf(q: Q, sql: string, params?: unknown[]): Promise<string | null> {
  await db.query("savepoint e");
  try {
    await q(sql, params);
    await db.query("release savepoint e");
    return null;
  } catch (e) {
    await db.query("rollback to savepoint e");
    return (e as Error).message;
  }
}

describe("Ficha de zona", () => {
  it("el backend la guarda, la quita y cada cambio queda en la bitácora", async () => {
    await scenario(async ({ admin, asUser }) => {
      const backend = asUser(USERS.backend);
      await backend(SET, [EVENT, JSON.stringify(SHEET)]);
      const row = (await admin("select zone_sheet, zone_sheet_at from events where id = $1", [EVENT])).rows[0];
      expect(row.zone_sheet.lugar).toBe("Parque de la Exposición");
      expect(row.zone_sheet_at).not.toBeNull();
      await backend(SET, [EVENT, null]);
      const cleared = (await admin("select zone_sheet, zone_sheet_at from events where id = $1", [EVENT])).rows[0];
      expect(cleared.zone_sheet).toBeNull();
      expect(cleared.zone_sheet_at).toBeNull();
      const log = (await admin("select summary from log_entries where event_id = $1 and kind = 'zone_sheet_updated' order by id", [EVENT])).rows;
      expect(log).toHaveLength(2);
      expect(log[0].summary).toMatch(/visita técnica/);
      expect(await errorOf(backend, SET, [EVENT, JSON.stringify(["no", "es", "objeto"])])).toMatch(/no es válida/);
    });
  });

  it("el cliente y quien no es del equipo no la cambian", async () => {
    await scenario(async ({ asUser }) => {
      expect(await errorOf(asUser(USERS.viewer), SET, [EVENT, JSON.stringify(SHEET)])).not.toBeNull();
      expect(await errorOf(asUser(USERS.outsider), SET, [EVENT, JSON.stringify(SHEET)])).not.toBeNull();
    });
  });
});
