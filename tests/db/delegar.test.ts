// Delegar pendientes a un tramitador con un enlace de 48 horas (decisión 119).
// Cada prueba corre en una transacción que se deshace al final. Se corre con `npm run test:db`.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";

const EVENT = "00000000-0000-0000-0000-0000000000e1";
const FOREIGN_EVENT = "00000000-0000-0000-0000-000000009905";
const USERS = {
  producer: "00000000-0000-0000-0000-0000000000a1", // productor de campo, nivel 2
  backend: "00000000-0000-0000-0000-0000000000a2", // productor general, nivel 1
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

const req = async (q: Q, key: string) =>
  (await q("select id, title, status, file_path, done_by from event_requirements where event_id = $1 and key = $2", [EVENT, key])).rows[0];
const CREATE = "select public.create_delegation($1, $2, $3::uuid[], $4::uuid[]) as d";
const VIEW = "select public.delegation_view($1) as v";
const SUBMIT = "select public.delegation_submit($1, $2, $3, $4, $5, $6)";
const REVIEW = "select public.review_delegation_item($1, $2, $3)";
const upload = (name: string) => `insert into storage.objects (bucket_id, name) values ('evidences', '${name}')`;

describe("Delegar con enlace", () => {
  it("el productor delega documentos y una alerta; el tramitador, sin cuenta, solo ve esas tareas", async () => {
    await scenario(async ({ admin, asUser, anon }) => {
      const producer = asUser(USERS.producer);
      const contratos = await req(admin, "contratos");
      const facturas = await req(admin, "facturas");
      const alertId = (await producer("select public.raise_alert($1, 2, 'Falta el permiso del grupo electrógeno', 'Llamar a la municipalidad') as id", [EVENT])).rows[0].id;

      expect(await errorOf(producer, CREATE, [EVENT, " ", [contratos.id], []])).toMatch(/nombre de quien va a tramitar/);
      expect(await errorOf(producer, CREATE, [EVENT, "Rosa", [], []])).toMatch(/al menos un pendiente/);
      expect(await errorOf(asUser(USERS.viewer), CREATE, [EVENT, "Rosa", [contratos.id], []])).toMatch(/No tienes permiso/);
      expect(await errorOf(asUser(USERS.outsider), CREATE, [EVENT, "Rosa", [contratos.id], []])).toMatch(/No tienes permiso/);

      const d = (await producer(CREATE, [EVENT, "Rosa Quispe", [contratos.id, facturas.id], [alertId]])).rows[0].d;
      expect(d.token).toMatch(/^[A-Za-z0-9_-]{24}$/);
      const hours = (new Date(d.expires_at).getTime() - Date.now()) / 3_600_000;
      expect(hours).toBeGreaterThan(47.9);
      expect(hours).toBeLessThan(48.1);

      // La base guarda la huella, nunca la clave.
      const stored = (await admin("select token_hash from delegations where id = $1", [d.id])).rows[0];
      expect(stored.token_hash).not.toContain(d.token);
      expect(await errorOf(producer, "select token_hash from delegations")).toMatch(/permission denied/);

      // El mismo pendiente no se delega dos veces a la vez.
      expect(await errorOf(producer, CREATE, [EVENT, "Otro", [contratos.id], []])).toMatch(/ya está delegado a Rosa Quispe/);

      const v = (await anon(VIEW, [d.token])).rows[0].v;
      expect(v.helper).toBe("Rosa Quispe");
      expect(v.expired).toBe(false);
      expect(v.items.map((i: { title: string }) => i.title)).toEqual([contratos.title, facturas.title, "Falta el permiso del grupo electrógeno"]);
      expect(await errorOf(anon, VIEW, ["clave-que-no-existe-xxxx"])).toMatch(/no existe o fue anulado/);
      // Sin clave, el tramitador no ve nada de la base.
      expect((await anon("select * from event_requirements")).rowCount).toBe(0);
      expect(await errorOf(anon, "select * from delegation_items")).toMatch(/permission denied/);

      const log = (await admin("select summary from log_entries where kind = 'delegation_updated' and entity_id = $1", [d.id])).rows;
      expect(log[0].summary).toMatch(/delegó 3 pendientes a Rosa Quispe \(tramitador\)/);
    });
  });

  it("lo que sube llega «Por aprobar»; al aprobarlo entra al expediente y la bitácora nombra a los dos", async () => {
    await scenario(async ({ admin, asUser, anon }) => {
      const producer = asUser(USERS.producer);
      const contratos = await req(admin, "contratos");
      const d = (await producer(CREATE, [EVENT, "Rosa Quispe", [contratos.id], []])).rows[0].d;
      const item = (await anon(VIEW, [d.token])).rows[0].v.items[0];
      const path = `${EVENT}/expediente/delegado/${d.id}/abc-contrato.pdf`;

      // Sube a su carpeta, y solo ahí.
      await anon(upload(path));
      expect(await errorOf(anon, upload(`${EVENT}/expediente/otro.pdf`))).toMatch(/row-level security/);
      expect(await errorOf(anon, upload(`${FOREIGN_EVENT}/expediente/delegado/${d.id}/x.pdf`))).toMatch(/row-level security/);
      expect(await errorOf(anon, SUBMIT, [d.token, item.id, `${EVENT}/expediente/otro.pdf`, "x.pdf", "aa", null])).toMatch(/no pertenece a este enlace/);
      expect(await errorOf(anon, SUBMIT, ["clave-que-no-existe-xxxx", item.id, path, "x.pdf", "aa", null])).toMatch(/no existe o fue anulado/);

      await anon(SUBMIT, [d.token, item.id, path, "contrato.pdf", "f00d", "Firmado hoy"]);
      expect((await anon(VIEW, [d.token])).rows[0].v.items[0].status).toBe("submitted");
      const pending = (await admin("select title, status, level from alerts where rule_key = 'delegacion_por_aprobar' and entity_id = $1", [item.id])).rows;
      expect(pending).toEqual([{ title: `Por aprobar: ${contratos.title}`, status: "open", level: 2 }]);
      // Quien revisa ve el archivo antes de aprobar; el cliente no.
      expect((await producer("select name from storage.objects where name = $1", [path])).rowCount).toBe(1);
      expect((await asUser(USERS.viewer)("select name from storage.objects where name = $1", [path])).rowCount).toBe(0);

      expect(await errorOf(asUser(USERS.viewer), REVIEW, [item.id, true, null])).toMatch(/No tienes permiso/);
      expect(await errorOf(producer, REVIEW, [item.id, false, " "])).toMatch(/qué hay que corregir/);
      await producer(REVIEW, [item.id, true, null]);

      const done = await req(admin, "contratos");
      expect(done).toMatchObject({ status: "done", file_path: path, done_by: USERS.producer });
      expect((await admin("select status from alerts where rule_key = 'delegacion_por_aprobar' and entity_id = $1", [item.id])).rows[0].status).toBe("resolved");
      const log = (await admin("select summary from log_entries where kind = 'requirement_updated' and entity_id = $1", [contratos.id])).rows;
      expect(log.at(-1)!.summary).toMatch(/llegó por delegación: lo subió Rosa Quispe \(tramitador\) y .+ lo aprobó/);
      // Ya aprobado, el enlace no acepta otro archivo para esa tarea.
      expect(await errorOf(anon, SUBMIT, [d.token, item.id, path, "x.pdf", "aa", null])).toMatch(/ya fue aprobada/);
    });
  });

  it("una alerta delegada se levanta con la evidencia del tramitador; rechazar deja corregir", async () => {
    await scenario(async ({ admin, asUser, anon }) => {
      const producer = asUser(USERS.producer);
      const alertId = (await producer("select public.raise_alert($1, 3, 'Falta la póliza del escenario', null) as id", [EVENT])).rows[0].id;
      const d = (await producer(CREATE, [EVENT, "Luis", [], [alertId]])).rows[0].d;
      const item = (await anon(VIEW, [d.token])).rows[0].v.items[0];
      const path = `${EVENT}/expediente/delegado/${d.id}/poliza.jpg`;
      await anon(SUBMIT, [d.token, item.id, path, "poliza.jpg", "beef", null]);

      await producer(REVIEW, [item.id, false, "Está borrosa, toma otra foto"]);
      const seen = (await anon(VIEW, [d.token])).rows[0].v.items[0];
      expect(seen).toMatchObject({ status: "rejected", review_note: "Está borrosa, toma otra foto" });
      expect((await admin("select status from alerts where id = $1", [alertId])).rows[0].status).toBe("open");

      await anon(SUBMIT, [d.token, item.id, path, "poliza.jpg", "cafe", null]);
      await producer(REVIEW, [item.id, true, null]);
      expect((await admin("select status, resolved_by from alerts where id = $1", [alertId])).rows[0]).toEqual({ status: "resolved", resolved_by: USERS.producer });
      const ev = (await admin("select file_path, sha256, captured_by from evidences where alert_id = $1", [alertId])).rows;
      expect(ev).toEqual([{ file_path: path, sha256: "cafe", captured_by: USERS.producer }]);
      const log = (await admin("select summary from log_entries where kind = 'alert_resolved' and entity_id = $1", [alertId])).rows;
      expect(log.at(-1)!.summary).toMatch(/Levantada con evidencia de Luis \(tramitador\)/);
    });
  });

  it("el enlace vence a las 48 horas y se puede anular", async () => {
    await scenario(async ({ admin, asUser, anon }) => {
      const producer = asUser(USERS.producer);
      const contratos = await req(admin, "contratos");
      const d = (await producer(CREATE, [EVENT, "Rosa", [contratos.id], []])).rows[0].d;
      const item = (await anon(VIEW, [d.token])).rows[0].v.items[0];
      const path = `${EVENT}/expediente/delegado/${d.id}/x.pdf`;

      await admin("update delegations set expires_at = now() - interval '1 minute' where id = $1", [d.id]);
      expect((await anon(VIEW, [d.token])).rows[0].v.expired).toBe(true);
      expect(await errorOf(anon, upload(path))).toMatch(/row-level security/);
      expect(await errorOf(anon, SUBMIT, [d.token, item.id, path, "x.pdf", "aa", null])).toMatch(/venció/);
      // Vencido, el documento se puede delegar de nuevo.
      const again = (await producer(CREATE, [EVENT, "Pedro", [contratos.id], []])).rows[0].d;

      await producer("select public.revoke_delegation($1)", [again.id]);
      expect(await errorOf(anon, VIEW, [again.token])).toMatch(/no existe o fue anulado/);
      expect(await errorOf(anon, upload(`${EVENT}/expediente/delegado/${again.id}/x.pdf`))).toMatch(/row-level security/);
    });
  });

  it("las alertas de documento se delegan como documento, y anon no puede llamar lo interno", async () => {
    await scenario(async ({ admin, asUser, anon }) => {
      const producer = asUser(USERS.producer);
      const contratos = await req(admin, "contratos");
      const docAlert = (
        await admin("insert into alerts (event_id, level, rule_key, title, entity_type, entity_id) values ($1, 3, 'documento_pendiente', 'Documento vencido: x', 'requirement', $2) returning id", [EVENT, contratos.id])
      ).rows[0].id;
      expect(await errorOf(producer, CREATE, [EVENT, "Rosa", [], [docAlert]])).toMatch(/delega el documento del expediente/);
      expect(await errorOf(anon, CREATE, [EVENT, "Rosa", [contratos.id], []])).toMatch(/permission denied/);
      expect(await errorOf(anon, REVIEW, [contratos.id, true, null])).toMatch(/permission denied/);
    });
  });
});
