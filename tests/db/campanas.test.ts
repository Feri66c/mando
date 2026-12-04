// Migración 38 · Campañas con varias fechas (decisión 131): una campaña une varios eventos completos bajo una marca.
// Cada prueba corre en una transacción que se deshace al final. Se corre con `npm run test:db`.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";

import { withDocuments } from "@mando/core/requirements";

const ORG = "00000000-0000-0000-0000-000000000001";
const EVENT = "00000000-0000-0000-0000-0000000000e1";
const USERS = {
  producer: "00000000-0000-0000-0000-0000000000a1",
  backend: "00000000-0000-0000-0000-0000000000a2",
  viewer: "00000000-0000-0000-0000-0000000000a3",
  outsider: "00000000-0000-0000-0000-000000009903",
} as const;

const config = JSON.parse(readFileSync(new URL("../../config/tipos-de-evento.json", import.meta.url), "utf8"));
const SAMPLING = JSON.stringify(withDocuments(config.tipos.find((t: { clave: string }) => t.clave === "sampling")));
const CAMPAIGN =
  "select public.create_campaign($1, 'Feria Mistura', 'Marca', 'Costa Verde', 'America/Lima', $2::jsonb, '{}'::jsonb, 'Brief madre', $3::jsonb) as r";
const ADD = "select public.add_campaign_date($1, $2, $3, $4) as id";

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

describe("Campañas con varias fechas", () => {
  it("crea la campaña con todas sus fechas como eventos completos", async () => {
    await scenario(async ({ admin, asUser }) => {
      const backend = asUser(USERS.backend);
      const dates = [
        { key_time: "2026-12-10T15:00:00Z", nombre: "Día 1" },
        { key_time: "2026-12-11T15:00:00Z", nombre: "Día 2", lugar: "Stand B" },
        { key_time: "2026-12-12T15:00:00Z" },
      ];
      const r = (await backend(CAMPAIGN, [ORG, SAMPLING, JSON.stringify(dates)])).rows[0].r;
      expect(r.events).toHaveLength(3);
      const rows = (
        await admin("select name, venue_name, campaign_id, starts_at from events where id = any($1::uuid[]) order by starts_at", [r.events])
      ).rows;
      expect(rows.map((x) => x.name)).toEqual(["Feria Mistura · Día 1", "Feria Mistura · Día 2", "Feria Mistura · Fecha 3"]);
      expect(rows.map((x) => x.venue_name)).toEqual(["Costa Verde", "Stand B", "Costa Verde"]);
      expect(new Set(rows.map((x) => x.campaign_id))).toEqual(new Set([r.campaign]));
      // Cada fecha trae su brief y su minuto a minuto.
      expect(Number((await admin("select count(*) from briefs where event_id = $1", [r.events[0]])).rows[0].count)).toBe(1);
      expect(Number((await admin("select count(*) from route_items where event_id = $1", [r.events[2]])).rows[0].count)).toBeGreaterThan(0);
      // La ve quien creó la campaña.
      expect((await backend("select name from campaigns where id = $1", [r.campaign])).rows[0].name).toBe("Feria Mistura");

      // Sumar una fecha copia el tipo y el brief madre.
      const extra = (await backend(ADD, [r.campaign, "2026-12-20T20:00:00Z", "Cierre", null])).rows[0].id;
      const e = (await admin("select name, campaign_id, kind from events where id = $1", [extra])).rows[0];
      expect(e).toMatchObject({ name: "Feria Mistura · Cierre", campaign_id: r.campaign, kind: "sampling" });
      expect((await admin("select body from briefs where event_id = $1", [extra])).rows[0].body).toBe("Brief madre");
    });
  });

  it("solo el productor general crea campañas; sin fechas, no hay campaña", async () => {
    await scenario(async ({ admin, asUser }) => {
      const dates = JSON.stringify([{ key_time: "2026-12-10T15:00:00Z" }]);
      expect(await errorOf(asUser(USERS.outsider), CAMPAIGN, [ORG, SAMPLING, dates])).toMatch(/Solo un productor general/);
      expect(await errorOf(asUser(USERS.backend), CAMPAIGN, [ORG, SAMPLING, "[]"])).toMatch(/al menos una fecha/);
      // Una fecha mala deshace todo.
      const bad = JSON.stringify([{ key_time: "2026-12-10T15:00:00Z" }, { key_time: "nada" }]);
      expect(await errorOf(asUser(USERS.backend), CAMPAIGN, [ORG, SAMPLING, bad])).toMatch(/fecha 2/);
      expect((await admin("select count(*) from campaigns")).rows[0].count).toBe("0");
      // Alguien de fuera no la ve ni suma fechas.
      const r = (await asUser(USERS.backend)(CAMPAIGN, [ORG, SAMPLING, dates])).rows[0].r;
      expect((await asUser(USERS.outsider)("select count(*) from campaigns")).rows[0].count).toBe("0");
      expect(await errorOf(asUser(USERS.outsider), ADD, [r.campaign, "2026-12-20T20:00:00Z", null, null])).toMatch(/Solo el productor general/);
    });
  });
});
