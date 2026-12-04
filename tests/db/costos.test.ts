// Biblioteca de costos (decisión 136): datos privados del productor general.
// Cada prueba corre en una transacción que se deshace al final. Se corre con `npm run test:db`.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";

const USERS = {
  producer: "00000000-0000-0000-0000-0000000000a1",
  backend: "00000000-0000-0000-0000-0000000000a2",
  viewer: "00000000-0000-0000-0000-0000000000a3",
  outsider: "00000000-0000-0000-0000-000000009903",
} as const;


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

const ORG = "00000000-0000-0000-0000-000000000001";
const OTHER_ORG = "00000000-0000-0000-0000-000000009904";
const SAVE = "select public.save_cost_source($1, $2::jsonb, $3::jsonb) as id";
const SOURCE = { title: "Sampling Wong 2025", file_name: "wong.xlsx", origin: "propio", event_type: "Sampling", country: "Perú", currency: "PEN", budget_year: 2025, adjust_pct: 100, usd_rate: 3.75 };
const ITEMS = [
  { rubro: "STF", concept_key: "anfitriona", concept: "Anfitriona", unit: "jornada", quantity: 6, days: 2, unit_cost: 150 },
  { rubro: "TRA", concept_key: "flete", concept: "Flete", unit: "viaje", quantity: 2, days: 1, unit_cost: 375 },
];

describe("Biblioteca de costos (privada)", () => {
  it("el productor general guarda, ve los promedios y borra", async () => {
    await scenario(async ({ asUser }) => {
      const backend = asUser(USERS.backend);
      const id = (await backend(SAVE, [ORG, JSON.stringify(SOURCE), JSON.stringify(ITEMS)])).rows[0].id;
      await backend(SAVE, [ORG, JSON.stringify({ ...SOURCE, title: "Feria EE.UU.", event_type: "Feria", currency: "USD", usd_rate: 1, adjust_pct: 50 }), JSON.stringify([{ ...ITEMS[0], unit_cost: 200 }])]);
      const all = (await backend("select * from public.cost_library_stats($1)", [ORG])).rows;
      const hostess = all.find((r) => r.concept_key === "anfitriona");
      expect(hostess.samples).toBe(2);
      expect(Number(hostess.min_usd)).toBe(40); // 150 / 3.75
      expect(Number(hostess.max_usd)).toBe(100); // 200 USD × 50 %
      expect(Number(hostess.avg_usd)).toBe(70);
      const sampling = (await backend("select * from public.cost_library_stats($1, 'sampling')", [ORG])).rows;
      expect(sampling.find((r) => r.concept_key === "anfitriona").samples).toBe(1);
      expect((await backend("select count(*)::int as n from cost_items")).rows[0].n).toBe(3);
      await backend("select public.delete_cost_source($1)", [id]);
      expect((await backend("select count(*)::int as n from cost_sources")).rows[0].n).toBe(1);
    });
  });

  it("nadie más la lee ni la escribe", async () => {
    await scenario(async ({ asUser, anon }) => {
      const id = (await asUser(USERS.backend)(SAVE, [ORG, JSON.stringify(SOURCE), JSON.stringify(ITEMS)])).rows[0].id;
      for (const user of [USERS.producer, USERS.viewer, USERS.outsider]) {
        const q = asUser(user);
        expect((await q("select count(*)::int as n from cost_items")).rows[0].n).toBe(0);
        expect((await q("select count(*)::int as n from cost_sources")).rows[0].n).toBe(0);
        expect(await errorOf(q, "select * from public.cost_library_stats($1)", [ORG])).toMatch(/solo del productor general/);
        expect(await errorOf(q, SAVE, [ORG, JSON.stringify(SOURCE), JSON.stringify(ITEMS)])).toMatch(/solo del productor general/);
        expect(await errorOf(q, "select public.delete_cost_source($1)", [id])).not.toBeNull();
        expect(await errorOf(q, "insert into cost_sources (organization_id, title, currency, usd_rate) values ($1, 'x', 'PEN', 1)", [ORG])).not.toBeNull();
      }
      expect(await errorOf(anon, "select count(*) from cost_items")).not.toBeNull();
      expect(await errorOf(anon, "select * from public.cost_library_stats($1)", [ORG])).not.toBeNull();
      // El admin de una organización no ve la de otra.
      expect(await errorOf(asUser(USERS.backend), "select * from public.cost_library_stats($1)", [OTHER_ORG])).toMatch(/solo del productor general/);
      expect(await errorOf(asUser(USERS.backend), "update cost_items set unit_cost = 1")).not.toBeNull();
    });
  });

  it("rechaza un presupuesto vacío o con claves raras", async () => {
    await scenario(async ({ asUser }) => {
      const backend = asUser(USERS.backend);
      expect(await errorOf(backend, SAVE, [ORG, JSON.stringify(SOURCE), "[]"])).toMatch(/no tiene partidas/);
      expect(await errorOf(backend, SAVE, [ORG, JSON.stringify(SOURCE), JSON.stringify([{ ...ITEMS[0], concept_key: "Mal Clave!" }])])).not.toBeNull();
    });
  });
});
