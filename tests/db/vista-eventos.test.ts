// «Mis eventos» (decisión 100): prioridad y ocultar por persona; bloquear y eliminar solo el backend.
// Cada prueba corre en una transacción que se deshace al final. Se corre con `npm run test:db`.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";

const USERS = {
  producer: "00000000-0000-0000-0000-0000000000a1", // miembro de la organización, no administra
  backend: "00000000-0000-0000-0000-0000000000a2", // administra la organización
} as const;
const EVENT = "00000000-0000-0000-0000-0000000000e1";
const VIEWER = "00000000-0000-0000-0000-0000000000a3";

type Q = (sql: string, params?: unknown[]) => Promise<pg.QueryResult>;
let db: pg.Client;

beforeAll(async () => {
  db = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
  await db.connect();
});
afterAll(async () => {
  await db?.end();
});

async function scenario<T>(fn: (s: { admin: Q; asUser: (userId: string) => Q; anon: Q }) => Promise<T>): Promise<T> {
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
  const anon: Q = async (sql, params) => {
    await db.query("set local role anon");
    await db.query("select set_config('request.jwt.claims', '{}', true)");
    const result = await db.query(sql, params);
    await db.query("reset role");
    return result;
  };
  try {
    return await fn({ admin, asUser, anon });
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

describe("Ordenar, ocultar, bloquear y eliminar eventos", () => {
  it("cada persona pone su prioridad y oculta solo para sí", async () => {
    await scenario(async ({ admin, asUser }) => {
      await asUser(USERS.producer)("select public.set_my_event_view($1, 1::smallint, true)", [EVENT]);
      const mine = (await admin("select priority, hidden_at from event_members where event_id = $1 and profile_id = $2", [EVENT, USERS.producer])).rows[0];
      expect(mine.priority).toBe(1);
      expect(mine.hidden_at).not.toBeNull();
      const other = (await admin("select priority, hidden_at from event_members where event_id = $1 and profile_id = $2", [EVENT, USERS.backend])).rows[0];
      expect(other).toMatchObject({ priority: 2, hidden_at: null });
      await asUser(USERS.producer)("select public.set_my_event_view($1, null, false)", [EVENT]);
      expect((await admin("select hidden_at from event_members where event_id = $1 and profile_id = $2", [EVENT, USERS.producer])).rows[0].hidden_at).toBeNull();
      expect(await errorOf(asUser(USERS.producer), "select public.set_my_event_view($1, 5::smallint, null)", [EVENT])).toMatch(/prioridad/);
    });
  });

  it("solo el backend bloquea, con motivo, y queda en la bitácora", async () => {
    await scenario(async ({ admin, asUser }) => {
      expect(await errorOf(asUser(USERS.producer), "select public.set_event_block($1, 'crisis', null)", [EVENT])).toMatch(/productor general/);
      expect(await errorOf(asUser(USERS.backend), "select public.set_event_block($1, 'otra', null)", [EVENT])).toMatch(/motivo/);
      await asUser(USERS.backend)("select public.set_event_block($1, 'crisis', 'Lluvia fuerte')", [EVENT]);
      const ev = (await asUser(VIEWER)("select blocked_reason, blocked_note from events where id = $1", [EVENT])).rows[0];
      expect(ev).toMatchObject({ blocked_reason: "crisis", blocked_note: "Lluvia fuerte" });
      const log = (await admin("select summary from log_entries where event_id = $1 order by id desc limit 1", [EVENT])).rows[0].summary;
      expect(log).toMatch(/bloqueó el evento por crisis\. Lluvia fuerte/);
      await asUser(USERS.backend)("select public.set_event_block($1, null, null)", [EVENT]);
      expect((await admin("select blocked_at from events where id = $1", [EVENT])).rows[0].blocked_at).toBeNull();
    });
  });

  it("solo el backend elimina (a la papelera) y restaura", async () => {
    await scenario(async ({ admin, asUser }) => {
      expect(await errorOf(asUser(USERS.producer), "select public.set_event_archived($1, 'prueba')", [EVENT])).toMatch(/productor general/);
      await asUser(USERS.backend)("select public.set_event_archived($1, 'prueba')", [EVENT]);
      expect((await admin("select archived_reason from events where id = $1", [EVENT])).rows[0].archived_reason).toBe("prueba");
      await asUser(USERS.backend)("select public.set_event_archived($1, null)", [EVENT]);
      expect((await admin("select archived_at from events where id = $1", [EVENT])).rows[0].archived_at).toBeNull();
    });
  });
});
