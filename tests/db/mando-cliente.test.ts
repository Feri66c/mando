// Pieza 46 · Mando Cliente (decisión 147).
// Cada prueba corre en una transacción que se deshace al final. Se corre con `npm run test:db`.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";

const EVENT = "00000000-0000-0000-0000-0000000000e1";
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

const PICK = "select public.set_client_pick($1, $2, $3, $4, $5, $6)";
const VIEW = "select public.client_view($1) as v";
const ASK = "select public.client_ask($1, $2, $3, $4, $5, $6) as id";

async function photo(admin: Q, name: string, visible = true): Promise<string> {
  return (
    await admin(
      `insert into evidences (event_id, kind, file_path, note, captured_at, captured_by, visible_to_viewer)
       values ($1, 'photo', $2, $3, now(), $4, $5) returning id`,
      [EVENT, `${EVENT}/${name}.jpg`, name, USERS.producer, visible],
    )
  ).rows[0].id as string;
}

describe("Lo que ve el cliente lo decide el productor general", () => {
  it("solo el backend marca «Para el cliente»; el productor y el cliente no", async () => {
    await scenario(async ({ admin, asUser }) => {
      const id = await photo(admin, "escenario");
      expect(await errorOf(asUser(USERS.producer), PICK, [EVENT, "evidence", id, true, null, null])).toMatch(/productor general/);
      expect(await errorOf(asUser(USERS.viewer), PICK, [EVENT, "evidence", id, true, null, null])).toMatch(/productor general/);
      expect(await errorOf(asUser(USERS.backend), PICK, [EVENT, "evidence", id, true, "antes", "Así empezamos"])).toBeNull();
      // Nadie escribe directo en la tabla de marcas, y el productor ni siquiera la lee.
      expect(await errorOf(asUser(USERS.backend), "insert into client_picks (event_id, kind, ref) values ($1, 'log', '1')", [EVENT])).toMatch(/permission denied/);
      expect((await asUser(USERS.producer)("select count(*)::int as n from client_picks")).rows[0].n).toBe(0);
      expect((await asUser(USERS.backend)("select count(*)::int as n from client_picks")).rows[0].n).toBe(1);
      const log = (await admin("select count(*)::int as n from log_entries where event_id = $1 and kind = 'client_pick' and not visible_to_viewer", [EVENT])).rows[0];
      expect(log.n).toBe(1);
    });
  });

  it("una entrada interna de la bitácora sale al cliente solo si el backend la marca, y se vuelve a ocultar", async () => {
    await scenario(async ({ admin, asUser }) => {
      const internal = (await admin("select id from log_entries where event_id = $1 and summary like 'Nota interna%'", [EVENT])).rows[0].id;
      const viewer = asUser(USERS.viewer);
      const seen = async () => (await viewer("select count(*)::int as n from log_entries where id = $1", [internal])).rows[0].n;
      expect(await seen()).toBe(0);
      await asUser(USERS.backend)(PICK, [EVENT, "log", String(internal), true, null, "Ajustamos detalles con el proveedor de sonido"]);
      expect(await seen()).toBe(1);
      let view = (await viewer(VIEW, [EVENT])).rows[0].v;
      expect(view.log.map((l: { text: string }) => l.text)).toContain("Ajustamos detalles con el proveedor de sonido");
      expect(view.log.map((l: { text: string }) => l.text)).not.toContain("Nota interna: renegociar con el proveedor");

      // Ocultar también una que el sistema dejó visible.
      const visible = (await admin("select id from log_entries where event_id = $1 and summary = 'Montaje iniciado'", [EVENT])).rows[0].id;
      await asUser(USERS.backend)(PICK, [EVENT, "log", String(internal), false, null, null]);
      await asUser(USERS.backend)(PICK, [EVENT, "log", String(visible), false, null, null]);
      expect(await seen()).toBe(0);
      view = (await viewer(VIEW, [EVENT])).rows[0].v;
      expect(view.log.map((l: { text: string }) => l.text)).not.toContain("Montaje iniciado");
    });
  });

  it("la galería del cliente muestra solo las fotos marcadas, con su antes / después, y el archivo solo si puede verla", async () => {
    await scenario(async ({ admin, asUser }) => {
      const a = await photo(admin, "antes");
      const b = await photo(admin, "rack-interno", false);
      await admin("insert into storage.objects (bucket_id, name) values ('evidences', $1), ('evidences', $2)", [`${EVENT}/antes.jpg`, `${EVENT}/rack-interno.jpg`]);
      const viewer = asUser(USERS.viewer);
      expect((await viewer(VIEW, [EVENT])).rows[0].v.photos).toEqual([]);
      await asUser(USERS.backend)(PICK, [EVENT, "evidence", a, true, "antes", null]);
      const photos = (await viewer(VIEW, [EVENT])).rows[0].v.photos;
      expect(photos).toHaveLength(1);
      expect(photos[0]).toMatchObject({ id: a, stage: "antes", caption: "antes" });
      const files = (await viewer("select name from storage.objects where bucket_id = 'evidences' and name like $1 order by name", [`${EVENT}/%`])).rows;
      expect(files.map((f) => f.name)).toEqual([`${EVENT}/antes.jpg`]);
      // Si el backend marca la interna, el cliente ya puede abrirla.
      await asUser(USERS.backend)(PICK, [EVENT, "evidence", b, true, "despues", "Listo para el show"]);
      expect((await viewer("select count(*)::int as n from storage.objects where name = $1", [`${EVENT}/rack-interno.jpg`])).rows[0].n).toBe(1);
    });
  });

  it("no se marca algo de otro evento", async () => {
    await scenario(async ({ asUser }) => {
      expect(await errorOf(asUser(USERS.backend), PICK, [EVENT, "evidence", "00000000-0000-0000-0000-000000000000", true, null, null])).toMatch(/no es de este evento/);
      expect(await errorOf(asUser(USERS.backend), PICK, [EVENT, "log", "999999999", true, null, null])).toMatch(/no es de la bitácora/);
    });
  });
});

describe("La vista del cliente", () => {
  it("la abren el cliente y el backend (vista previa); el productor y los de afuera no", async () => {
    await scenario(async ({ asUser }) => {
      expect((await asUser(USERS.viewer)(VIEW, [EVENT])).rows[0].v.preview).toBe(false);
      expect((await asUser(USERS.backend)(VIEW, [EVENT])).rows[0].v.preview).toBe(true);
      expect(await errorOf(asUser(USERS.producer), VIEW, [EVENT])).toMatch(/cliente y el productor general/);
      expect(await errorOf(asUser(USERS.outsider), VIEW, [EVENT])).toMatch(/cliente y el productor general/);
    });
  });

  it("trae el avance de la planificación, los hitos y la frase que pone el backend", async () => {
    await scenario(async ({ asUser }) => {
      expect(await errorOf(asUser(USERS.producer), "select public.set_client_headline($1, $2)", [EVENT, "Todo en orden"])).toMatch(/productor general/);
      await asUser(USERS.backend)("select public.set_client_headline($1, $2)", [EVENT, "Montaje al 70 %, todo en orden"]);
      const v = (await asUser(USERS.viewer)(VIEW, [EVENT])).rows[0].v;
      expect(v.event.headline).toBe("Montaje al 70 %, todo en orden");
      expect(v.planning.map((p: { key: string }) => p.key)).toEqual(["legal", "personal", "tecnico", "presupuesto", "aprobaciones"]);
      expect(Array.isArray(v.milestones)).toBe(true);
      expect(v.route.total).toBeGreaterThan(0);
      await asUser(USERS.backend)("select public.set_client_headline($1, $2)", [EVENT, "  "]);
      expect((await asUser(USERS.viewer)(VIEW, [EVENT])).rows[0].v.event.headline).toBeNull();
    });
  });
});

describe("Cliente pide", () => {
  it("el cliente escribe: queda su pedido, se enciende una alerta para la producción y ve el estado", async () => {
    await scenario(async ({ admin, asUser }) => {
      const viewer = asUser(USERS.viewer);
      const id = (await viewer(ASK, [EVENT, "mensaje", "Que el logo del escenario sea el nuevo", null, null, null])).rows[0].id;
      const alert = (await admin("select a.level, a.title, a.status, a.raised_by from client_requests r join alerts a on a.id = r.alert_id where r.id = $1", [id])).rows[0];
      expect(alert).toMatchObject({ level: 2, title: "Cliente pide: Que el logo del escenario sea el nuevo", status: "open", raised_by: USERS.viewer });
      // La producción lo ve en sus alertas.
      const team = (await asUser(USERS.producer)("select count(*)::int as n from alerts where title like 'Cliente pide:%'")).rows[0];
      expect(team.n).toBe(1);
      let req = (await viewer(VIEW, [EVENT])).rows[0].v.requests[0];
      expect(req).toMatchObject({ kind: "mensaje", status: "open" });
      // La producción lo atiende: el cliente lo ve resuelto.
      await admin("update alerts set status = 'resolved', resolved_at = now() where title like 'Cliente pide:%'");
      req = (await viewer(VIEW, [EVENT])).rows[0].v.requests[0];
      expect(req.status).toBe("resolved");
      const log = (await admin("select count(*)::int as n from log_entries where event_id = $1 and kind = 'client_request'", [EVENT])).rows[0];
      expect(log.n).toBe(1);
    });
  });

  it("adjunta una referencia: archivo en la carpeta del cliente o un enlace https", async () => {
    await scenario(async ({ admin, asUser }) => {
      const viewer = asUser(USERS.viewer);
      const path = `${EVENT}/cliente/ref-1.jpg`;
      await viewer("insert into storage.objects (bucket_id, name) values ('evidences', $1)", [path]);
      expect(await errorOf(viewer, ASK, [EVENT, "referencia", "Así queremos el backing", path, "backing.jpg", "https://ejemplo.pe/ref"])).toBeNull();
      expect(await errorOf(viewer, ASK, [EVENT, "referencia", "x", `${EVENT}/otra/ref.jpg`, null, null])).toMatch(/no es de este evento/);
      expect(await errorOf(viewer, ASK, [EVENT, "referencia", "x", null, null, "javascript:alert(1)"])).toMatch(/http/);
      // El productor con visibilidad completa abre el archivo; alguien de afuera no.
      expect((await asUser(USERS.producer)("select count(*)::int as n from storage.objects where name = $1", [path])).rows[0].n).toBe(1);
      expect((await asUser(USERS.outsider)("select count(*)::int as n from storage.objects where name = $1", [path])).rows[0].n).toBe(0);
      const n = (await admin("select count(*)::int as n from client_requests where event_id = $1", [EVENT])).rows[0].n;
      expect(n).toBe(1);
    });
  });

  it("los botones son del cliente: ni el equipo ni los de afuera piden por él, y nadie escribe directo", async () => {
    await scenario(async ({ asUser }) => {
      expect(await errorOf(asUser(USERS.backend), ASK, [EVENT, "mensaje", "hola", null, null, null])).toMatch(/del cliente/);
      expect(await errorOf(asUser(USERS.producer), ASK, [EVENT, "mensaje", "hola", null, null, null])).toMatch(/del cliente/);
      expect(await errorOf(asUser(USERS.outsider), ASK, [EVENT, "mensaje", "hola", null, null, null])).toMatch(/del cliente/);
      expect(await errorOf(asUser(USERS.viewer), ASK, [EVENT, "mensaje", "   ", null, null, null])).toMatch(/Escribe/);
      expect(
        await errorOf(asUser(USERS.viewer), "insert into client_requests (event_id, kind, body, created_by) values ($1, 'mensaje', 'x', $2)", [EVENT, USERS.viewer]),
      ).toMatch(/permission denied/);
    });
  });
});
