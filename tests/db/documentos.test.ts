// Migración 45 · Documentos máster (decisión 146): moldes por organización, documentos con número correlativo,
// firmas, anulación con motivo, derechos de imagen con aviso y archivo del evento.
// Cada prueba corre en una transacción que se deshace al final. Se corre con `npm run test:db`.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";

const EVENT = "00000000-0000-0000-0000-0000000000e1";
const ORG = "00000000-0000-0000-0000-000000000001";
const USERS = {
  producer: "00000000-0000-0000-0000-0000000000a1",
  backend: "00000000-0000-0000-0000-0000000000a2",
  viewer: "00000000-0000-0000-0000-0000000000a3",
  outsider: "00000000-0000-0000-0000-000000009903",
} as const;

const SIG = { name: "Ana Pérez", image: "data:image/png;base64," + "A".repeat(400) };
const CREATE = "select public.create_event_document($1, $2::jsonb) as r";
const doc = (extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    template_key: "cargo-recepcion",
    template_title: "Cargo de recepción",
    prefix: "CARGO",
    body: "Por medio del presente, Ana Pérez declara haber recibido de Luces SAC lo detallado.",
    data: { recibe_nombre: "Ana Pérez", entrega_nombre: "Luis" },
    items: [{ cantidad: "4", descripcion: "Par LED", serie: "", estado: "Bueno" }],
    signers: [
      { role: "entrega", label: "Entrega" },
      { role: "recibe", label: "Recibe" },
    ],
    signatures: { recibe: SIG },
    ...extra,
  });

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

describe("Documentos generados", () => {
  it("numera por organización, guarda la firma con huella y deja constancia en la bitácora", async () => {
    await scenario(async ({ admin, asUser }) => {
      const producer = asUser(USERS.producer);
      const a = (await producer(CREATE, [EVENT, doc()])).rows[0].r;
      const b = (await producer(CREATE, [EVENT, doc()])).rows[0].r;
      expect(a.number).toBe("CARGO-0001");
      expect(b.number).toBe("CARGO-0002");
      const row = (await admin("select * from event_documents where id = $1", [a.id])).rows[0];
      expect(row.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(row.signatures.recibe.name).toBe("Ana Pérez");
      expect(row.signatures.recibe.signed_at).toBeTruthy();
      expect(row.signatures.entrega).toBeUndefined();
      const log = await admin("select summary from log_entries where entity_id = $1", [a.id]);
      expect(log.rows[0].summary).toContain("CARGO-0001");
    });
  });

  it("el cliente y los de afuera no generan ni leen", async () => {
    await scenario(async ({ asUser }) => {
      expect(await errorOf(asUser(USERS.viewer), CREATE, [EVENT, doc()])).toMatch(/permiso/);
      expect(await errorOf(asUser(USERS.outsider), CREATE, [EVENT, doc()])).toMatch(/permiso/);
      await asUser(USERS.producer)(CREATE, [EVENT, doc()]);
      expect((await asUser(USERS.viewer)("select * from event_documents")).rowCount).toBe(0);
      expect((await asUser(USERS.backend)("select * from event_documents")).rowCount).toBe(1);
    });
  });

  it("no se edita ni se borra; se firma un espacio vacío una sola vez y se anula con motivo", async () => {
    await scenario(async ({ admin, asUser }) => {
      const producer = asUser(USERS.producer);
      const { id } = (await producer(CREATE, [EVENT, doc()])).rows[0].r;
      expect(await errorOf(admin, "update event_documents set body = 'otro' where id = $1", [id])).toMatch(/no se edita/);
      expect(await errorOf(admin, "delete from event_documents where id = $1", [id])).toMatch(/no se borra/);
      await producer("select public.sign_event_document($1, 'entrega', $2::jsonb)", [id, JSON.stringify({ ...SIG, name: "Luis" })]);
      expect(await errorOf(producer, "select public.sign_event_document($1, 'entrega', $2::jsonb)", [id, JSON.stringify(SIG)])).toMatch(/ya está firmado/);
      expect(await errorOf(producer, "select public.sign_event_document($1, 'testigo', $2::jsonb)", [id, JSON.stringify(SIG)])).toMatch(/no corresponde/);
      expect(await errorOf(producer, "select public.annul_event_document($1, '')", [id])).toMatch(/por qué/);
      await asUser(USERS.backend)("select public.annul_event_document($1, 'Se llenó mal la cantidad')", [id]);
      const row = (await admin("select status, annul_reason, signatures from event_documents where id = $1", [id])).rows[0];
      expect(row.status).toBe("anulado");
      expect(row.signatures.entrega.name).toBe("Luis");
    });
  });

  it("rechaza una firma que no es imagen", async () => {
    await scenario(async ({ asUser }) => {
      const bad = doc({ signatures: { recibe: { name: "X", image: "javascript:alert(1)" } } });
      expect(await errorOf(asUser(USERS.producer), CREATE, [EVENT, bad])).toMatch(/firma no es válida/);
    });
  });
});

describe("Derechos de imagen", () => {
  it("avisa a 30 días, alerta al vencer y se resuelve al anular", async () => {
    await scenario(async ({ admin, asUser }) => {
      const producer = asUser(USERS.producer);
      const soon = (await admin("select (current_date + 10)::text as d")).rows[0].d;
      const rights = (extra: object) =>
        doc({ template_key: "derecho-imagen", template_title: "Derecho de uso de imagen", prefix: "DUI", purpose: "Redes sociales de la marca", signatures: {}, ...extra });
      const a = (await producer(CREATE, [EVENT, rights({ valid_until: soon, data: { titular_nombre: "Rosa" } })])).rows[0].r;
      let alert = (await admin("select level, title, status from alerts where entity_id = $1", [a.id])).rows;
      expect(alert).toHaveLength(1);
      expect(alert[0].level).toBe(2);
      expect(alert[0].title).toContain("DUI-0001 · Rosa");

      const past = (await admin("select (current_date - 3)::text as d")).rows[0].d;
      const b = (await producer(CREATE, [EVENT, rights({ valid_until: past })])).rows[0].r;
      alert = (await admin("select level, rule_key from alerts where entity_id = $1 and status <> 'resolved'", [b.id])).rows;
      expect(alert[0].level).toBe(3);
      expect(alert[0].rule_key).toBe("image_rights_expired");

      await producer("select public.annul_event_document($1, 'Renovado con otra autorización')", [a.id]);
      const open = await admin("select 1 from alerts where entity_id = $1 and status <> 'resolved'", [a.id]);
      expect(open.rowCount).toBe(0);
      expect((await admin("select public.check_image_rights_all() as n")).rows[0].n).toBe(1);
    });
  });
});

describe("Moldes", () => {
  it("solo el productor general ajusta moldes; el equipo los lee", async () => {
    await scenario(async ({ asUser }) => {
      const patch = JSON.stringify({ title: "Cargo de recepción", prefix: "CARGO", clauses: "Texto nuevo {{evento}}" });
      expect(await errorOf(asUser(USERS.producer), "select public.save_doc_template($1, 'cargo-recepcion', $2::jsonb)", [ORG, patch])).toMatch(/productor general/);
      await asUser(USERS.backend)("select public.save_doc_template($1, 'cargo-recepcion', $2::jsonb)", [ORG, patch]);
      const own = (await asUser(USERS.backend)("select public.save_doc_template($1, null, $2::jsonb) as k", [ORG, JSON.stringify({ title: "Acta de vigilancia", prefix: "VIG", clauses: "x" })])).rows[0].k;
      expect(own).toMatch(/^propio-/);
      expect((await asUser(USERS.producer)("select key from doc_templates order by key")).rowCount).toBe(2);
      expect((await asUser(USERS.viewer)("select key from doc_templates")).rowCount).toBe(0);
      expect(await errorOf(asUser(USERS.backend), "select public.save_doc_template($1, null, $2::jsonb)", [ORG, JSON.stringify({ title: "Mal", prefix: "x1" })])).toMatch(/prefijo/);
    });
  });
});

describe("Archivo del evento", () => {
  it("el equipo sube con ruta del evento, cambia el tipo y quita dejando constancia", async () => {
    await scenario(async ({ admin, asUser }) => {
      const producer = asUser(USERS.producer);
      const add = "select public.add_event_file($1, $2::jsonb) as id";
      expect(await errorOf(producer, add, [EVENT, JSON.stringify({ file_path: "otro/archivo/x.pdf" })])).toMatch(/no es válido/);
      const id = (await producer(add, [EVENT, JSON.stringify({ file_path: `${EVENT}/archivo/abc-contrato.pdf`, title: "Contrato luces", category: "contratos" })])).rows[0].id;
      await producer("select public.move_event_file($1, 'cotizaciones')", [id]);
      expect(await errorOf(asUser(USERS.viewer), add, [EVENT, JSON.stringify({ file_path: `${EVENT}/archivo/y.pdf` })])).toMatch(/permiso/);
      await asUser(USERS.backend)("select public.remove_event_file($1)", [id]);
      const row = (await admin("select category, removed_at from event_files where id = $1", [id])).rows[0];
      expect(row.category).toBe("cotizaciones");
      expect(row.removed_at).not.toBeNull();
      expect((await admin("select count(*)::int as n from log_entries where entity_id = $1", [id])).rows[0].n).toBe(2);
    });
  });
});

describe("Volver al texto de MANDO", () => {
  it("un molde de MANDO vuelve a sus cláusulas y uno propio se oculta", async () => {
    await scenario(async ({ asUser }) => {
      const backend = asUser(USERS.backend);
      await backend("select public.save_doc_template($1, 'cargo-recepcion', $2::jsonb)", [ORG, JSON.stringify({ title: "Cargo", prefix: "CARGO", clauses: "Otro texto" })]);
      await backend("select public.reset_doc_template($1, 'cargo-recepcion')", [ORG]);
      const row = (await backend("select clauses, active from doc_templates where key = 'cargo-recepcion'")).rows[0];
      expect(row).toEqual({ clauses: "", active: true });
    });
  });
});
