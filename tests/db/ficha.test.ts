// Migración 35 · Ficha del evento (decisiones 121 a 126): código interno inmutable, dirección con mapa,
// hora del cliente, cuentas oficiales y referencias del brief con nota.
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
const DETAILS = "select public.set_event_details($1, $2, $3, $4, $5, $6::jsonb)";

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

describe("Código interno del evento", () => {
  it("cada evento nace con su orden de servicio y la hora del servidor; nadie la cambia", async () => {
    await scenario(async ({ admin, asUser }) => {
      const backend = asUser(USERS.backend);
      const seeded = (await admin("select service_code from events where id = $1", [EVENT])).rows[0].service_code;
      expect(seeded).toMatch(/^OS-\d{8}-\d{4}-\d{4,}$/);

      const id = (await backend(CREATE, [ORG, SAMPLING])).rows[0].id;
      const row = (await admin("select service_code, created_at, to_char(created_at at time zone 'America/Lima', 'YYYYMMDD-HH24MI') as lima from events where id = $1", [id])).rows[0];
      expect(row.service_code).toMatch(/^OS-\d{8}-\d{4}-\d{4,}$/);
      expect(row.service_code.slice(3, 16)).toBe(row.lima);
      expect(row.service_code).not.toBe(seeded);

      // Ni siquiera el administrador de la base reescribe el código o la fecha.
      expect(await errorOf(admin, "update events set service_code = 'OS-1' where id = $1", [id])).toMatch(/no se pueden cambiar/);
      expect(await errorOf(admin, "update events set created_at = now() - interval '1 day' where id = $1", [id])).toMatch(/no se pueden cambiar/);
      // Lo demás del evento sí se edita.
      await admin("update events set name = 'Récord de marinera · Fecha 2' where id = $1", [id]);

      // Al insertar, la hora la pone el servidor aunque se mande otra.
      const forged = (
        await admin(
          "insert into events (organization_id, name, created_at) values ($1, 'Con fecha inventada', '2020-01-01') returning service_code, created_at",
          [ORG],
        )
      ).rows[0];
      expect(new Date(forged.created_at).getFullYear()).toBeGreaterThan(2025);
    });
  });
});

describe("Ficha del evento", () => {
  it("el backend guarda dirección, coordenadas, hora del cliente y cuentas; queda en la bitácora", async () => {
    await scenario(async ({ admin, asUser }) => {
      const backend = asUser(USERS.backend);
      await backend(DETAILS, [EVENT, "Av. Javier Prado Este 4200, Surco", -12.0861, -76.9742, "Europe/London", JSON.stringify({ instagram: "marca.pe", linkedin: "company/marca", tiktok: "" })]);
      const e = (await admin("select venue_address, latitude, longitude, client_timezone, social_accounts from events where id = $1", [EVENT])).rows[0];
      expect(e).toEqual({
        venue_address: "Av. Javier Prado Este 4200, Surco",
        latitude: -12.0861,
        longitude: -76.9742,
        client_timezone: "Europe/London",
        social_accounts: { instagram: "marca.pe", linkedin: "company/marca" },
      });
      const log = (await admin("select kind::text, summary from log_entries where event_id = $1 order by id desc limit 1", [EVENT])).rows[0];
      expect(log.kind).toBe("event_details_updated");

      // Se puede vaciar.
      await backend(DETAILS, [EVENT, "", null, null, null, "{}"]);
      expect((await admin("select client_timezone, latitude from events where id = $1", [EVENT])).rows[0]).toEqual({ client_timezone: null, latitude: null });
    });
  });

  it("rechaza datos que no cuadran y a quien no es backend", async () => {
    await scenario(async ({ asUser }) => {
      const backend = asUser(USERS.backend);
      expect(await errorOf(backend, DETAILS, [EVENT, "x", -12, null, null, "{}"])).toMatch(/latitud y longitud/);
      expect(await errorOf(backend, DETAILS, [EVENT, "x", null, null, "Marte/Base", "{}"])).toMatch(/zona horaria/);
      expect(await errorOf(backend, DETAILS, [EVENT, "x", null, null, null, JSON.stringify({ twitter: "x" })])).toMatch(/desconocida/);
      expect(await errorOf(backend, DETAILS, [EVENT, "x", null, null, null, JSON.stringify({ instagram: "mi marca" })])).toMatch(/no es válida/);
      expect(await errorOf(asUser(USERS.producer), DETAILS, [EVENT, "x", null, null, null, "{}"])).toMatch(/backend/);
      expect(await errorOf(asUser(USERS.outsider), DETAILS, [EVENT, "x", null, null, null, "{}"])).not.toBeNull();
    });
  });
});

describe("Referencias del brief", () => {
  it("una referencia guarda su nota y el equipo la lee", async () => {
    await scenario(async ({ admin, asUser }) => {
      const backend = asUser(USERS.backend);
      const id = (
        await backend("select public.add_brief_document($1, $2, $3, $4) as id", [EVENT, `${EVENT}/brief/ref-1.mp3`, "Ref. 1 · spot.mp3", "Locución: «La sonrisa que une al Perú»"])
      ).rows[0].id;
      expect((await admin("select note from brief_documents where id = $1", [id])).rows[0].note).toBe("Locución: «La sonrisa que une al Perú»");
      // La versión de tres datos sigue igual.
      await backend("select public.add_brief_document($1, $2, $3) as id", [EVENT, `${EVENT}/brief/plano.pdf`, "plano.pdf"]);
      const rows = (await asUser(USERS.producer)("select name, note from brief_documents where event_id = $1 order by created_at, name", [EVENT])).rows;
      expect(rows.map((r) => r.name).sort()).toEqual(["Ref. 1 · spot.mp3", "plano.pdf"]);
    });
  });
});
