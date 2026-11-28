// Un solo brief por evento (decisión 99): lo que se escribe al crear el evento es el brief que lee el equipo.
//
// Se corre con `npm run test:db`.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";

import { withDocuments } from "@mando/core/requirements";

const ORG = "00000000-0000-0000-0000-000000000001";
const BACKEND = "00000000-0000-0000-0000-0000000000a2";

const config = JSON.parse(readFileSync(new URL("../../config/tipos-de-evento.json", import.meta.url), "utf8"));
const SAMPLING = JSON.stringify(withDocuments(config.tipos.find((t: { clave: string }) => t.clave === "sampling")));
const CREATE =
  "select public.create_event_from_template($1, 'Sampling', null, null, 'America/Lima', '2026-12-06T15:00:00Z', $2::jsonb, '{}'::jsonb, $3) as id";

let db: pg.Client;
beforeAll(async () => {
  db = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
  await db.connect();
});
afterAll(async () => {
  await db?.end();
});

async function inTx(fn: () => Promise<void>) {
  await db.query("begin");
  try {
    await fn();
  } finally {
    await db.query("rollback");
  }
}
async function asBackend(sql: string, params?: unknown[]) {
  await db.query("set local role authenticated");
  await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: BACKEND, role: "authenticated" })]);
  const r = await db.query(sql, params);
  await db.query("reset role");
  return r;
}

describe("Brief de creación", () => {
  it("el brief escrito al crear el evento es la versión 1 que lee el equipo", async () => {
    await inTx(async () => {
      const id = (await asBackend(CREATE, [ORG, SAMPLING, "  Sampling de bebida en Larcomar para 300 personas.  "])).rows[0].id;
      const brief = (await asBackend("select version, summary from event_briefs where event_id = $1", [id])).rows[0];
      expect(brief).toEqual({ version: 1, summary: "Sampling de bebida en Larcomar para 300 personas." });
      const log = (await db.query("select count(*)::int as n from log_entries where event_id = $1 and kind = 'brief_updated'", [id])).rows[0];
      expect(log.n).toBe(1);
      // Corregirlo desde «Brief del evento» sube la versión.
      expect((await asBackend("select public.set_brief($1, 'Brief corregido') as v", [id])).rows[0].v).toBe(2);
    });
  });

  it("sin brief al crear, el equipo no recibe uno vacío", async () => {
    await inTx(async () => {
      const id = (await asBackend(CREATE, [ORG, SAMPLING, "   "])).rows[0].id;
      expect((await asBackend("select 1 from event_briefs where event_id = $1", [id])).rowCount).toBe(0);
    });
  });
});
