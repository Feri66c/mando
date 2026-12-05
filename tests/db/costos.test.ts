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

describe("Carga masiva (pieza 42)", () => {
  const H = (n: number) => n.toString(16).padStart(64, "0");
  const files = (n: number, from = 1) =>
    Array.from({ length: n }, (_, i) => ({ name: `p${from + i}.xlsx`, folder: "Conciertos/2024", path: `${ORG}/x/p${from + i}.xlsx`, signed_url: "https://x/y", size: 10, sha256: H(from + i) }));
  const CREATE = "select public.create_cost_import($1, $2::jsonb, $3::jsonb) as r";
  const CLAIM = "select * from public.cost_import_claim($1, $2, $3)";
  const DONE = "select public.cost_import_complete($1, $2, $3, $4::jsonb, $5::jsonb, $6::jsonb, $7) as s";

  it("encola, salta duplicados, el trabajador con la clave lee y guarda", async () => {
    await scenario(async ({ admin, asUser, anon }) => {
      const backend = asUser(USERS.backend);
      const r1 = (await backend(CREATE, [ORG, '{"origin":"propio"}', JSON.stringify(files(3))])).rows[0].r;
      expect(r1).toMatchObject({ queued: 3, duplicates: 0 });
      const r2 = (await backend(CREATE, [ORG, "{}", JSON.stringify(files(2, 3))])).rows[0].r;
      expect(r2).toMatchObject({ queued: 1, duplicates: 1 });
      const key = (await admin("select value from app_settings where key = 'avisos_secret'")).rows[0].value;
      expect(await errorOf(anon, CLAIM, ["mala-clave-mala-clave-mala-clave-0", null, 1])).toMatch(/solo del productor general/);
      const claimed = (await anon(CLAIM, [key, null, 2])).rows;
      expect(claimed).toHaveLength(2);
      expect(claimed[0].options.origin).toBe("propio");
      const src = { ...SOURCE, city: "Lima" };
      expect((await anon(DONE, [key, claimed[0].id, "done", JSON.stringify(src), JSON.stringify(ITEMS), null, null])).rows[0].s).toBe("done");
      // Mismo contenido con otro nombre: va a dudas.
      expect((await anon(DONE, [key, claimed[1].id, "done", JSON.stringify(src), JSON.stringify(ITEMS), null, null])).rows[0].s).toBe("review");
      const review = (await backend("select status, doubts, draft from cost_import_files where id = $1", [claimed[1].id])).rows[0];
      expect(review.doubts[0]).toMatch(/mismo presupuesto/);
      // La URL firmada no se lee desde la app.
      expect(await errorOf(backend, "select signed_url from cost_import_files")).not.toBeNull();
      // Error: reintenta hasta 3 veces; «retry» no gasta intento.
      const [third] = (await anon(CLAIM, [key, null, 1])).rows;
      expect((await anon(DONE, [key, third.id, "retry", null, null, null, "ocupada"])).rows[0].s).toBe("pending");
      expect((await admin("select attempts from cost_import_files where id = $1", [third.id])).rows[0].attempts).toBe(0);
      // El productor general resuelve la duda.
      await backend("select public.resolve_cost_review($1, $2::jsonb, $3::jsonb)", [claimed[1].id, JSON.stringify({ ...src, title: "Otro" }), JSON.stringify(ITEMS)]);
      expect((await backend("select count(*)::int as n from cost_sources")).rows[0].n).toBe(2);
      const market = (await backend("select * from public.cost_market($1, null, 'lima', null)", [ORG])).rows;
      expect(market.find((m) => m.concept_key === "anfitriona").samples).toBe(2);
    });
  });

  it("precios raros fuera del promedio, «Sí cuenta» y unir partidas", async () => {
    await scenario(async ({ asUser }) => {
      const backend = asUser(USERS.backend);
      for (const cost of [150, 160, 140, 155, 2000]) {
        await backend(SAVE, [ORG, JSON.stringify(SOURCE), JSON.stringify([{ ...ITEMS[0], unit_cost: cost }])]);
      }
      let m = (await backend("select * from public.cost_market($1)", [ORG])).rows.find((r) => r.concept_key === "anfitriona");
      expect(m.samples).toBe(4);
      expect(m.outliers).toBe(1);
      const odd = (await backend("select id from cost_items where outlier")).rows[0].id;
      await backend("select public.set_cost_item_counts($1, true)", [odd]);
      m = (await backend("select * from public.cost_market($1)", [ORG])).rows.find((r) => r.concept_key === "anfitriona");
      expect(m.samples).toBe(5);
      await backend(SAVE, [ORG, JSON.stringify(SOURCE), JSON.stringify([{ ...ITEMS[0], concept_key: "promotora", concept: "Promotora" }])]);
      const n = (await backend("select public.add_cost_suggestions($1, $2::jsonb) as n", [ORG, JSON.stringify([{ from_keys: ["anfitriona", "promotora"], to_key: "anfitriona", to_name: "Anfitriona o promotora", reason: "Mismo rol" }])])).rows[0].n;
      expect(n).toBe(1);
      const id = (await backend("select id from cost_suggestions")).rows[0].id;
      await backend("select public.resolve_cost_suggestion($1, true)", [id]);
      expect((await backend("select count(*)::int as n from cost_items where concept_key = 'promotora'")).rows[0].n).toBe(0);
    });
  });

  it("editar un precio raro lo recalcula y deja de ser raro (pieza 43)", async () => {
    await scenario(async ({ asUser }) => {
      const backend = asUser(USERS.backend);
      for (const cost of [150, 160, 140, 155, 2000]) {
        await backend(SAVE, [ORG, JSON.stringify(SOURCE), JSON.stringify([{ ...ITEMS[0], unit_cost: cost }])]);
      }
      const odd = (await backend("select id, source_id from cost_items where outlier")).rows[0];
      const r = (await backend("select public.update_cost_item($1, $2::jsonb) as r", [odd.id, JSON.stringify({ unit_cost: 200, unit: "día" })])).rows[0].r;
      expect(r.outlier).toBe(false);
      const item = (await backend("select unit_cost, unit_cost_usd, unit, outlier from cost_items where id = $1", [odd.id])).rows[0];
      expect(Number(item.unit_cost)).toBe(200);
      expect(Number(item.unit_cost_usd)).toBeCloseTo(200 / 3.75, 3);
      expect(item.unit).toBe("día");
      expect(Number((await backend("select total from cost_sources where id = $1", [odd.source_id])).rows[0].total)).toBe(6 * 2 * 200);
      // Mover a otra partida
      await backend("select public.update_cost_item($1, $2::jsonb)", [odd.id, JSON.stringify({ concept_key: "coordinadora", concept: "Coordinadora" })]);
      expect((await backend("select concept_key from cost_items where id = $1", [odd.id])).rows[0].concept_key).toBe("coordinadora");
      expect(await errorOf(backend, "select public.update_cost_item($1, $2::jsonb)", [odd.id, JSON.stringify({ unit_cost: -1 })])).toMatch(/negativo/);
      expect(await errorOf(backend, "select public.update_cost_item($1, $2::jsonb)", [odd.id, JSON.stringify({ concept_key: "Mal Clave!" })])).toMatch(/no es válida/);
      for (const user of [USERS.producer, USERS.viewer, USERS.outsider]) {
        expect(await errorOf(asUser(user), "select public.update_cost_item($1, $2::jsonb)", [odd.id, JSON.stringify({ unit_cost: 1 })])).toMatch(/solo del productor general/);
      }
    });
  });

  it("guarda el rango de inversión editado, solo el productor general (pieza 43)", async () => {
    await scenario(async ({ asUser }) => {
      const EVENT = "00000000-0000-0000-0000-0000000000e1";
      const SAVE_EST = "select public.save_cost_estimate($1, $2::jsonb) as at";
      const data = { currency: "PEN", lines: [{ concept: "Escenario", quantity: 1, days: 1, unitCost: 1800, stars: 3 }], notes: "" };
      const backend = asUser(USERS.backend);
      await backend(SAVE_EST, [EVENT, JSON.stringify(data)]);
      await backend(SAVE_EST, [EVENT, JSON.stringify({ ...data, notes: "editado" })]);
      const rows = (await backend("select data from cost_estimates where event_id = $1", [EVENT])).rows;
      expect(rows).toHaveLength(1);
      expect(rows[0].data.notes).toBe("editado");
      expect(await errorOf(backend, SAVE_EST, [EVENT, JSON.stringify({ lines: "x" })])).toMatch(/no es válido/);
      for (const user of [USERS.producer, USERS.viewer, USERS.outsider]) {
        const q = asUser(user);
        expect((await q("select count(*)::int as n from cost_estimates")).rows[0].n).toBe(0);
        expect(await errorOf(q, SAVE_EST, [EVENT, JSON.stringify(data)])).toMatch(/solo del productor general/);
      }
    });
  });

  it("nadie más ve la cola ni la usa", async () => {
    await scenario(async ({ asUser, anon }) => {
      await asUser(USERS.backend)(CREATE, [ORG, "{}", JSON.stringify(files(1))]);
      for (const user of [USERS.producer, USERS.viewer, USERS.outsider]) {
        const q = asUser(user);
        expect((await q("select count(*)::int as n from cost_import_files")).rows[0].n).toBe(0);
        expect(await errorOf(q, CREATE, [ORG, "{}", JSON.stringify(files(1, 9))])).toMatch(/solo del productor general/);
        expect(await errorOf(q, CLAIM, [null, ORG, 1])).toMatch(/solo del productor general/);
        expect(await errorOf(q, "select * from public.cost_market($1)", [ORG])).toMatch(/solo del productor general/);
      }
      expect(await errorOf(anon, CLAIM, [null, null, 1])).not.toBeNull();
      expect(await errorOf(asUser(USERS.backend), CREATE, [ORG, "{}", JSON.stringify([{ ...files(1, 20)[0], path: `${OTHER_ORG}/x.xlsx` }])])).toMatch(/fuera de tu carpeta/);
    });
  });
});
