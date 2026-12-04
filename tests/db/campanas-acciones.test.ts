// Migración 39 · Campañas por acciones y puntos (decisión 132): campaña → acciones con rango y día central → puntos.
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
  "select public.create_campaign_actions($1, 'Inca Kola 2027', 'Marca', 'Lima', 'America/Lima', $2::jsonb, '{}'::jsonb, 'Brief madre', $3::jsonb) as r";
const ADD_ACTION = "select public.add_campaign_action($1, $2::jsonb) as id";
const ADD_POINT = "select public.add_action_point($1, $2::jsonb) as id";
const PATRIAS = {
  nombre: "Activación Fiestas Patrias",
  desde: "2027-07-21",
  hasta: "2027-07-30",
  central: "2027-07-28T15:00:00Z",
  puntos: [
    { ciudad: "Lima", lugar: "Jockey Plaza", responsable: "Ana" },
    { ciudad: "Arequipa", lugar: "Real Plaza", responsable: "Luis" },
  ],
};
const NAVIDAD = { nombre: "Navidad", desde: "2027-12-20", hasta: "2027-12-24", central: "2027-12-24T15:00:00Z", puntos: [] };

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

describe("Campañas por acciones y puntos", () => {
  it("crea la campaña con acciones, rangos, día central y un evento por punto", async () => {
    await scenario(async ({ admin, asUser }) => {
      const backend = asUser(USERS.backend);
      const r = (await backend(CAMPAIGN, [ORG, SAMPLING, JSON.stringify([PATRIAS, NAVIDAD])])).rows[0].r;
      expect(r.events).toHaveLength(3);
      const code = (await admin("select code from campaigns where id = $1", [r.campaign])).rows[0].code;
      expect(code).toMatch(/^CP-\d{8}-\d{4}$/);
      const actions = (await backend("select position, name, starts_on::text, ends_on::text from campaign_actions where campaign_id = $1 order by position", [r.campaign])).rows;
      expect(actions).toEqual([
        { position: 1, name: "Activación Fiestas Patrias", starts_on: "2027-07-21", ends_on: "2027-07-30" },
        { position: 2, name: "Navidad", starts_on: "2027-12-20", ends_on: "2027-12-24" },
      ]);
      const rows = (
        await admin(
          `select e.name, e.venue_name, e.point_city, e.point_lead, e.point_position, e.campaign_id, a.position as action
             from events e join campaign_actions a on a.id = e.campaign_action_id
            where e.id = any($1::uuid[]) order by a.position, e.point_position`,
          [r.events],
        )
      ).rows;
      expect(rows.map((x) => x.name)).toEqual([
        "Inca Kola 2027 · Activación Fiestas Patrias · Lima · Jockey Plaza",
        "Inca Kola 2027 · Activación Fiestas Patrias · Arequipa · Real Plaza",
        "Inca Kola 2027 · Navidad",
      ]);
      expect(rows.map((x) => x.venue_name)).toEqual(["Jockey Plaza", "Real Plaza", "Lima"]);
      expect(rows.map((x) => x.point_lead)).toEqual(["Ana", "Luis", null]);
      expect(new Set(rows.map((x) => x.campaign_id))).toEqual(new Set([r.campaign]));
      // Cada punto es un evento completo: su brief y su minuto a minuto desde el día central.
      expect(Number((await admin("select count(*) from briefs where event_id = $1", [r.events[1]])).rows[0].count)).toBe(1);
      expect(Number((await admin("select count(*) from route_items where event_id = $1", [r.events[0]])).rows[0].count)).toBeGreaterThan(0);

      // Sumar una acción y un punto copia el tipo y el brief madre.
      const a3 = (
        await backend(ADD_ACTION, [r.campaign, JSON.stringify({ ...NAVIDAD, nombre: "Verano", desde: "2028-01-10", hasta: "2028-01-12", central: "2028-01-11T15:00:00Z", puntos: [{ ciudad: "Piura" }] })])
      ).rows[0].id;
      expect((await admin("select position from campaign_actions where id = $1", [a3])).rows[0].position).toBe(3);
      const p = (await backend(ADD_POINT, [a3, JSON.stringify({ ciudad: "Trujillo", lugar: "Mall Aventura", responsable: "Rosa" })])).rows[0].id;
      const e = (await admin("select name, point_position, kind from events where id = $1", [p])).rows[0];
      expect(e).toMatchObject({ name: "Inca Kola 2027 · Verano · Trujillo · Mall Aventura", point_position: 2, kind: "sampling" });
      expect((await admin("select body from briefs where event_id = $1", [p])).rows[0].body).toBe("Brief madre");
    });
  });

  it("valida rangos y permisos; si algo falla no se crea nada", async () => {
    await scenario(async ({ admin, asUser }) => {
      const ok = JSON.stringify([PATRIAS]);
      expect(await errorOf(asUser(USERS.outsider), CAMPAIGN, [ORG, SAMPLING, ok])).toMatch(/Solo un productor general/);
      expect(await errorOf(asUser(USERS.backend), CAMPAIGN, [ORG, SAMPLING, "[]"])).toMatch(/al menos una acción/);
      const backwards = JSON.stringify([PATRIAS, { ...NAVIDAD, desde: "2027-12-24", hasta: "2027-12-20" }]);
      expect(await errorOf(asUser(USERS.backend), CAMPAIGN, [ORG, SAMPLING, backwards])).toMatch(/acción 2/);
      const noName = JSON.stringify([{ ...PATRIAS, nombre: " " }]);
      expect(await errorOf(asUser(USERS.backend), CAMPAIGN, [ORG, SAMPLING, noName])).toMatch(/nombre de la acción 1/);
      expect((await admin("select count(*) from campaigns")).rows[0].count).toBe("0");
      // Alguien de fuera no ve la campaña ni sus acciones, ni suma.
      const r = (await asUser(USERS.backend)(CAMPAIGN, [ORG, SAMPLING, ok])).rows[0].r;
      expect((await asUser(USERS.outsider)("select count(*) from campaign_actions")).rows[0].count).toBe("0");
      expect(await errorOf(asUser(USERS.outsider), ADD_ACTION, [r.campaign, JSON.stringify(NAVIDAD)])).toMatch(/Solo el productor general/);
      const a = (await admin("select id from campaign_actions where campaign_id = $1", [r.campaign])).rows[0].id;
      expect(await errorOf(asUser(USERS.outsider), ADD_POINT, [a, "{}"])).toMatch(/Solo el productor general/);
    });
  });
});
