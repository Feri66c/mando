// Migración 37 · Borrar para siempre (decisión 129): solo desde la papelera, solo el backend, con constancia que no se borra.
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
const CREATE =
  "select public.create_event_from_template($1, 'Récord de marinera', 'Cliente', 'Parque', 'America/Lima', '2026-12-06T15:00:00Z', $2::jsonb, '{}'::jsonb) as id";
const PURGE = "select public.purge_events($1::uuid[], $2) as n";
const TRASH = "select public.set_event_archived($1, 'prueba')";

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

describe("Borrar para siempre", () => {
  it("borra de la papelera el evento con su bitácora y deja la constancia", async () => {
    await scenario(async ({ admin, asUser }) => {
      const backend = asUser(USERS.backend);
      const a = (await backend(CREATE, [ORG, SAMPLING])).rows[0].id;
      const b = (await backend(CREATE, [ORG, SAMPLING])).rows[0].id;
      const code = (await admin("select service_code from events where id = $1", [a])).rows[0].service_code;

      // Fuera de la papelera, no.
      expect(await errorOf(backend, PURGE, [[a], "ELIMINAR"])).toMatch(/no está en la papelera/);
      await backend(TRASH, [a]);
      await backend(TRASH, [b]);
      // Sin escribir ELIMINAR, no.
      expect(await errorOf(backend, PURGE, [[a], "si"])).toMatch(/escribe ELIMINAR/);
      // La productora no.
      expect(await errorOf(asUser(USERS.producer), PURGE, [[a], "ELIMINAR"])).toMatch(/Solo el productor general/);

      const logs = Number((await admin("select count(*) from log_entries where event_id = $1", [a])).rows[0].count);
      expect(logs).toBeGreaterThan(0);
      expect((await backend(PURGE, [[a, b, a], "eliminar"])).rows[0].n).toBe(2);

      expect((await admin("select count(*) from events where id = any($1::uuid[])", [[a, b]])).rows[0].count).toBe("0");
      expect((await admin("select count(*) from log_entries where event_id = any($1::uuid[])", [[a, b]])).rows[0].count).toBe("0");
      const t = (await backend("select service_code, log_count, log_hash, deleted_by from deleted_events where event_id = $1", [a])).rows[0];
      expect(t.service_code).toBe(code);
      expect(t.log_count).toBe(logs);
      expect(t.log_hash).toMatch(/^[0-9a-f]{64}$/);
      expect(t.deleted_by).toBe(USERS.backend);

      // La constancia no se toca, y la bitácora de los demás eventos sigue sin poder borrarse.
      expect(await errorOf(admin, "delete from deleted_events where event_id = $1", [a])).toMatch(/no se edita ni se borra/);
      expect(await errorOf(admin, "delete from log_entries where event_id = $1", [EVENT])).toMatch(/no se edita ni se borra/);
    });
  });

  it("se lleva también los archivos del evento: fotos, documentos y comprobantes; los de otros eventos quedan", async () => {
    await scenario(async ({ admin, asUser }) => {
      const backend = asUser(USERS.backend);
      const a = (await backend(CREATE, [ORG, SAMPLING])).rows[0].id;
      await admin("insert into storage.buckets (id, name) values ('after-party', 'after-party') on conflict do nothing");
      const files: [string, string][] = [
        ["evidences", `${a}/foto.jpg`],
        ["documentos", `${a}/archivo/contrato.pdf`],
        ["after-party", `${a}/boleta.jpg`],
        ["documentos", `${EVENT}/archivo/otro.pdf`],
      ];
      for (const [bucket, name] of files) await admin("insert into storage.objects (bucket_id, name) values ($1, $2)", [bucket, name]);
      await backend(TRASH, [a]);
      await backend(PURGE, [[a], "ELIMINAR"]);
      const left = (await admin("select bucket_id, name from storage.objects where name like $1 or name like $2 order by name", [`${a}/%`, `${EVENT}/archivo/%`])).rows;
      expect(left).toEqual([{ bucket_id: "documentos", name: `${EVENT}/archivo/otro.pdf` }]);
    });
  });

  it("si uno de los elegidos no se puede, no se borra ninguno", async () => {
    await scenario(async ({ admin, asUser }) => {
      const backend = asUser(USERS.backend);
      const a = (await backend(CREATE, [ORG, SAMPLING])).rows[0].id;
      await backend(TRASH, [a]);
      expect(await errorOf(backend, PURGE, [[a, EVENT], "ELIMINAR"])).toMatch(/no está en la papelera/);
      expect((await admin("select count(*) from events where id = $1", [a])).rows[0].count).toBe("1");
    });
  });
});
