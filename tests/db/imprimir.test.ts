// Migración 36 · Qué se imprime (decisión 128): el backend decide qué componentes se pueden imprimir fuera del backend.
// Cada prueba corre en una transacción que se deshace al final. Se corre con `npm run test:db`.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";

import { withDocuments } from "@mando/core/requirements";
import { composeCustomTemplate } from "@mando/core/custom-event";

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
const CREATE =
  "select public.create_event_from_template($1, 'Récord de marinera', 'Cliente', 'Parque', 'America/Lima', '2026-12-06T15:00:00Z', $2::jsonb, '{}'::jsonb) as id";
const SET = "select public.set_event_printables($1, $2::text[])";
const CUSTOM = JSON.stringify(composeCustomTemplate("Feria Andina", ["presupuesto-desglosado", "proveedores"], ["proveedores"]));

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

describe("Qué se imprime", () => {
  it("el evento nace con lo que el backend encendió; solo el backend lo cambia y queda en la bitácora", async () => {
    await scenario(async ({ admin, asUser }) => {
      const backend = asUser(USERS.backend);
      const id = (await backend(CREATE, [ORG, CUSTOM])).rows[0].id;
      const born = (await admin("select template -> 'imprimibles' as p from events where id = $1", [id])).rows[0].p;
      expect(born).toEqual(["proveedores"]);

      await backend(SET, [id, ["presupuesto-desglosado", "proveedores", "proveedores", ""]]);
      const after = (await admin("select template -> 'imprimibles' as p, template -> 'modulos' as m from events where id = $1", [id])).rows[0];
      expect(after.p).toEqual(["presupuesto-desglosado", "proveedores"]);
      expect(after.m).toEqual(["presupuesto-desglosado", "proveedores"]);
      const log = (await admin("select summary from log_entries where event_id = $1 and kind = 'printables_updated'", [id])).rows;
      expect(log).toHaveLength(1);

      await backend(SET, [id, []]);
      expect((await admin("select template -> 'imprimibles' as p from events where id = $1", [id])).rows[0].p).toEqual([]);

      // Un componente que el evento no tiene, no.
      expect(await errorOf(backend, SET, [id, ["exterior"]])).toMatch(/no es de este evento/);
    });
  });

  it("la productora y quien no es del equipo no lo cambian; un evento sin componentes no tiene qué elegir", async () => {
    await scenario(async ({ asUser }) => {
      expect(await errorOf(asUser(USERS.producer), SET, [EVENT, ["proveedores"]])).toMatch(/lo decide el backend/);
      expect(await errorOf(asUser(USERS.outsider), SET, [EVENT, []])).not.toBeNull();
      expect(await errorOf(asUser(USERS.backend), SET, [EVENT, []])).toMatch(/no tiene componentes/);
    });
  });
});
