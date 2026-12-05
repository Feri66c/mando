// Pieza 44 · Color y portada del evento (decisión 144).
// Cada prueba corre en una transacción que se deshace al final. Se corre con `npm run test:db`.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";

const EVENT = "00000000-0000-0000-0000-0000000000e1";
const USERS = {
  producer: "00000000-0000-0000-0000-0000000000a1",
  backend: "00000000-0000-0000-0000-0000000000a2",
  viewer: "00000000-0000-0000-0000-0000000000a3",
  outsider: "00000000-0000-0000-0000-000000009903",
} as const;

const ACCENTS = JSON.parse(readFileSync(new URL("../../config/acentos.json", import.meta.url), "utf8")).acentos as { clave: string }[];
const LOOK = "select public.set_event_look($1, $2, $3, $4)";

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

describe("Color y portada del evento", () => {
  it("el productor general elige color de la cartilla y portada; queda en la bitácora", async () => {
    await scenario(async ({ admin, asUser }) => {
      const backend = asUser(USERS.backend);
      const cover = `${EVENT}/marcas/portada.jpg`;
      await backend(LOOK, [EVENT, "violeta", cover, false]);
      let row = (await admin("select accent, cover_path from events where id = $1", [EVENT])).rows[0];
      expect(row).toEqual({ accent: "violeta", cover_path: cover });
      const log = (await admin("select count(*)::int as n from log_entries where event_id = $1 and kind = 'event_look_updated'", [EVENT])).rows[0];
      expect(log.n).toBe(1);

      // Cambiar solo el color conserva la portada; quitarla la borra.
      await backend(LOOK, [EVENT, "hielo", null, false]);
      row = (await admin("select accent, cover_path from events where id = $1", [EVENT])).rows[0];
      expect(row).toEqual({ accent: "hielo", cover_path: cover });
      await backend(LOOK, [EVENT, "hielo", null, true]);
      row = (await admin("select cover_path from events where id = $1", [EVENT])).rows[0];
      expect(row.cover_path).toBeNull();
    });
  });

  it("cada color de la cartilla de config/acentos.json lo acepta la base", async () => {
    await scenario(async ({ asUser }) => {
      const backend = asUser(USERS.backend);
      for (const a of ACCENTS) expect(await errorOf(backend, LOOK, [EVENT, a.clave, null, false])).toBeNull();
    });
  });

  it("rechaza colores fuera de la cartilla, portadas ajenas y a quien no es productor general", async () => {
    await scenario(async ({ asUser }) => {
      const backend = asUser(USERS.backend);
      expect(await errorOf(backend, LOOK, [EVENT, "rojo", null, false])).toMatch(/cartilla/);
      expect(await errorOf(backend, LOOK, [EVENT, "hielo", "otro/marcas/x.jpg", false])).toMatch(/PNG, JPG o WebP de este evento/);
      expect(await errorOf(backend, LOOK, [EVENT, "hielo", `${EVENT}/marcas/x.pdf`, false])).toMatch(/PNG, JPG o WebP/);
      expect(await errorOf(asUser(USERS.producer), LOOK, [EVENT, "hielo", null, false])).toMatch(/productor general/);
      expect(await errorOf(asUser(USERS.outsider), LOOK, [EVENT, "hielo", null, false])).not.toBeNull();
    });
  });
});
