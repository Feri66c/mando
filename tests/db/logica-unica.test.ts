// Migración 30 · Una sola lógica (decisiones 101 a 108): registro de piezas, estado único del evento,
// backends en todos los eventos de su organización, documentos que no nacen vencidos, casting → personal,
// desglose guardado, hoja de ruta propuesta y una sola entrada de cambios.
// Cada prueba corre en una transacción que se deshace al final. Se corre con `npm run test:db`.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";

import { withDocuments } from "@mando/core/requirements";

const ORG = "00000000-0000-0000-0000-000000000001";
const EVENT = "00000000-0000-0000-0000-0000000000e1";
const USERS = {
  producer: "00000000-0000-0000-0000-0000000000a1", // productor de campo, nivel 2
  backend: "00000000-0000-0000-0000-0000000000a2", // backend de la organización, nivel 1
  viewer: "00000000-0000-0000-0000-0000000000a3",
  outsider: "00000000-0000-0000-0000-000000009903",
} as const;

const config = JSON.parse(readFileSync(new URL("../../config/tipos-de-evento.json", import.meta.url), "utf8"));
const SAMPLING = JSON.stringify(withDocuments(config.tipos.find((t: { clave: string }) => t.clave === "sampling")));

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

const hoursFromNow = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
const phaseOf = async (q: Q, event = EVENT) =>
  (await q("select phase from public.my_event_phases() where event_id = $1", [event])).rows[0]?.phase;
const CHANGE = "select public.register_change($1, $2, $3, $4, $5) as r";

describe("Registro de piezas", () => {
  it("la base dice qué piezas tiene instaladas: aquí, 47 (la 47 de iPhone solo si está)", async () => {
    await scenario(async ({ asUser }) => {
      const rows = (await asUser(USERS.producer)("select * from public.mando_check()")).rows;
      expect(rows).toHaveLength(47);
      expect(rows.filter((r) => !r.installed)).toEqual([]);
    });
  });
});

describe("Un solo estado del evento", () => {
  it("pasa a «En vivo» a su hora y se cierra solo 12 horas después del fin; el backend lo reabre", async () => {
    await scenario(async ({ admin, asUser }) => {
      const backend = asUser(USERS.backend);
      await admin("update events set starts_at = $2, ends_at = $3 where id = $1", [EVENT, hoursFromNow(-1), hoursFromNow(5)]);
      expect(await phaseOf(backend)).toBe("en_vivo");
      expect((await admin("select status from events where id = $1", [EVENT])).rows[0].status).toBe("live");

      await admin("update events set ends_at = $2 where id = $1", [EVENT, hoursFromNow(-13)]);
      expect(await phaseOf(asUser(USERS.producer))).toBe("cerrado");
      const e = (await admin("select status, auto_closed, closed_by from events where id = $1", [EVENT])).rows[0];
      expect(e).toMatchObject({ status: "closed", auto_closed: true, closed_by: null });

      expect(await errorOf(asUser(USERS.producer), "select public.reopen_event($1)", [EVENT])).toMatch(/Solo el backend/);
      await backend("select public.reopen_event($1)", [EVENT]);
      expect(await phaseOf(backend)).toBe("en_vivo"); // reabierto ya no se cierra solo
      expect((await admin("select auto_close_off from events where id = $1", [EVENT])).rows[0].auto_close_off).toBe(true);
    });
  });

  it("antes de su hora: en planificación o listo; el backend puede empezarlo antes", async () => {
    await scenario(async ({ admin, asUser }) => {
      const backend = asUser(USERS.backend);
      await admin("update events set starts_at = $2, ends_at = $3 where id = $1", [EVENT, hoursFromNow(48), hoursFromNow(60)]);
      expect(["listo", "planificacion"]).toContain(await phaseOf(backend));
      await admin("update events set planning_gate = true where id = $1", [EVENT]);
      expect(await phaseOf(backend)).toBe("planificacion");
      expect((await backend("select missing from public.my_event_phases() where event_id = $1", [EVENT])).rows[0].missing).toMatch(/Legal|Personal|Presupuesto/);

      expect(await errorOf(asUser(USERS.producer), "select public.start_event($1)", [EVENT])).toMatch(/Solo el backend/);
      // Antes de hora no se empieza con la planificación incompleta; en modo diseño sí.
      expect(await errorOf(backend, "select public.start_event($1)", [EVENT])).toMatch(/Aún no se puede empezar/);
      await admin("update events set design_mode = true where id = $1", [EVENT]);
      await backend("select public.start_event($1)", [EVENT]);
      expect(await phaseOf(backend)).toBe("en_vivo");
    });
  });

  it("a su hora entra en vivo igual, pero con la planificación incompleta levanta una red flag", async () => {
    await scenario(async ({ admin }) => {
      await admin("update events set status = 'planned', planning_gate = true, starts_at = $2, ends_at = $3 where id = $1", [EVENT, hoursFromNow(-1), hoursFromNow(5)]);
      await admin("select public.sync_event_statuses()");
      expect((await admin("select status from events where id = $1", [EVENT])).rows[0].status).toBe("live");
      const flag = await admin("select level, detail from alerts where event_id = $1 and rule_key = 'live_incomplete'", [EVENT]);
      expect(flag.rows).toHaveLength(1);
      expect(flag.rows[0].level).toBe(4);
      expect(flag.rows[0].detail).toMatch(/^Falta: /);
    });
  });

  it("un evento cerrado se sigue pudiendo leer: el banco de talentos abre", async () => {
    await scenario(async ({ admin, asUser }) => {
      await admin("update events set status = 'closed', closed_at = now() where id = $1", [EVENT]);
      expect(await errorOf(asUser(USERS.backend), "select * from public.talent_bank($1)", [EVENT])).toBeNull();
    });
  });

  it("bloqueado frena también la base para el equipo; la papelera la frena para todos", async () => {
    await scenario(async ({ admin, asUser }) => {
      const producer = asUser(USERS.producer);
      const backend = asUser(USERS.backend);
      await admin("update events set starts_at = $2, ends_at = $3 where id = $1", [EVENT, hoursFromNow(100), hoursFromNow(110)]);
      await backend("select public.set_event_block($1, 'crisis', 'Revisión de seguridad')", [EVENT]);
      expect(await phaseOf(backend)).toBe("bloqueado");
      expect(await errorOf(producer, CHANGE, [EVENT, "otro", "Otra cosa", "otro", "Cambió el ingreso"])).toMatch(/bloqueó el evento/);
      expect(await errorOf(backend, CHANGE, [EVENT, "otro", "Otra cosa", "otro", "Cambió el ingreso"])).toBeNull();
      expect((await producer("select public.can_upload_evidence_file($1) as ok", [`${EVENT}/x.jpg`])).rows[0].ok).toBe(false);
      await backend("select public.set_event_block($1, null, null)", [EVENT]);

      await admin("update events set archived_at = now(), archived_reason = 'prueba' where id = $1", [EVENT]);
      expect(await errorOf(backend, CHANGE, [EVENT, "otro", "Otra cosa", "otro", "Algo"])).toMatch(/papelera/);
      expect(await phaseOf(backend)).toBe("papelera");
    });
  });
});

describe("Un backend está en todos los eventos de su organización", () => {
  it("al volverse backend entra a los eventos que ya existen, y a los nuevos", async () => {
    await scenario(async ({ admin, asUser }) => {
      const member = async (event: string, who: string) =>
        (await admin("select role, level from event_members where event_id = $1 and profile_id = $2", [event, who])).rows[0];
      expect(await member(EVENT, USERS.outsider)).toBeUndefined();
      await admin("insert into organization_members (organization_id, profile_id, is_admin) values ($1, $2, true)", [ORG, USERS.outsider]);
      expect(await member(EVENT, USERS.outsider)).toEqual({ role: "backend", level: 1 });

      // Un evento nuevo de otro backend también lo suma.
      const id = (
        await asUser(USERS.backend)(
          "select public.create_event_from_template($1, 'Sampling', null, null, 'America/Lima', $2, $3::jsonb, '{}'::jsonb) as id",
          [ORG, hoursFromNow(24 * 40), SAMPLING],
        )
      ).rows[0].id;
      expect(await member(id, USERS.outsider)).toEqual({ role: "backend", level: 1 });
      expect((await admin("select title from event_members where event_id = $1 and profile_id = $2", [id, USERS.backend])).rows[0].title).toBe("Productor general");
    });
  });
});

describe("Ningún documento nace vencido", () => {
  it("un evento creado con poco tiempo: lo que no alcanza nace urgente, con 48 horas desde hoy", async () => {
    await scenario(async ({ admin, asUser }) => {
      const id = (
        await asUser(USERS.backend)(
          "select public.create_event_from_template($1, 'Sampling', null, null, 'America/Lima', $2, $3::jsonb, '{}'::jsonb) as id",
          [ORG, hoursFromNow(24 * 4), SAMPLING],
        )
      ).rows[0].id;
      const rows = (await admin("select due_at, urgent from event_requirements where event_id = $1", [id])).rows;
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((r) => r.due_at === null || new Date(r.due_at).getTime() > Date.now() + 47 * 3600_000)).toBe(true);
      expect(rows.some((r) => r.urgent)).toBe(true);
      // Las reglas de reloj no levantan «Documento vencido» el día que nace.
      await asUser(USERS.backend)("select public.evaluate_clock_rules($1)", [id]);
      expect((await admin("select count(*)::int as n from alerts where event_id = $1 and title like 'Documento vencido%'", [id])).rows[0].n).toBe(0);
    });
  });
});

describe("Del casting aprobado al Personal", () => {
  it("quien el cliente aprueba en el casting pasa solo al Personal del evento", async () => {
    await scenario(async ({ admin, asUser }) => {
      const producer = asUser(USERS.producer);
      const person = (
        await producer("select public.save_talent($1, null, 'Gabriela Torres', 'dni', '70111222', array['anfitriona'], '{}'::jsonb, null, null, true) as id", [EVENT])
      ).rows[0].id;
      const item = (await producer("select public.add_casting_from_talent($1, $2, 'Anfitriona') as id", [EVENT, person])).rows[0].id;
      const inPersonal = async () => (await admin("select role from event_people where event_id = $1 and person_id = $2", [EVENT, person])).rows[0];
      expect(await inPersonal()).toBeUndefined();
      await asUser(USERS.viewer)("select public.decide_casting($1, 'approved', null)", [item]);
      expect(await inPersonal()).toEqual({ role: "Anfitriona" });
    });
  });
});

describe("Desglose guardado y hoja de ruta propuesta", () => {
  const ITEMS = JSON.stringify([
    { codigo: "A-01", rubro: "sonido", item: "Sistema de sonido", unidad: "servicio", cantidad: 1, dias: 2 },
    { codigo: "A-02", rubro: "luces", item: "Luces", unidad: "servicio", cantidad: 1, dias: 1 },
  ]);

  it("el backend guarda el desglose y lo pasa al presupuesto por cotizar, sin repetir", async () => {
    await scenario(async ({ admin, asUser }) => {
      const backend = asUser(USERS.backend);
      expect(await errorOf(asUser(USERS.producer), "select public.save_breakdown($1, $2::jsonb)", [EVENT, ITEMS])).toMatch(/lo maneja el backend/);
      const id = (await backend("select public.save_breakdown($1, $2::jsonb, null, null) as id", [EVENT, ITEMS])).rows[0].id;
      expect((await backend("select public.apply_breakdown_to_budget($1) as n", [id])).rows[0].n).toBe(2);
      expect((await backend("select public.apply_breakdown_to_budget($1) as n", [id])).rows[0].n).toBe(0);
      const lines = (await admin("select title, quantity, unit_cost from event_budget_lines where event_id = $1 and breakdown_code is not null order by breakdown_code", [EVENT])).rows;
      expect(lines.map((l) => [l.title, Number(l.quantity), Number(l.unit_cost)])).toEqual([
        ["Sistema de sonido · servicio", 2, 0],
        ["Luces · servicio", 1, 0],
      ]);
      expect(await asUser(USERS.viewer)("select count(*)::int as n from event_breakdowns").then((r) => r.rows[0].n)).toBe(0);
    });
  });

  it("la hoja de ruta propuesta reemplaza a la de la plantilla solo antes de empezar", async () => {
    await scenario(async ({ admin, asUser }) => {
      const backend = asUser(USERS.backend);
      const id = (
        await backend(
          "select public.create_event_from_template($1, 'Sampling', null, null, 'America/Lima', $2, $3::jsonb, '{}'::jsonb) as id",
          [ORG, hoursFromNow(24 * 40), SAMPLING],
        )
      ).rows[0].id;
      const proposal = JSON.stringify([
        { titulo: "Montaje", inicio_min: -180, duracion_min: 150, clave: false },
        { titulo: "Apertura", inicio_min: 0, duracion_min: 60, clave: true },
        { titulo: "Desmontaje", inicio_min: 240, duracion_min: 90, clave: false },
      ]);
      expect((await backend("select public.replace_route_from_proposal($1, $2::jsonb) as n", [id, proposal])).rows[0].n).toBe(3);
      const titles = (await admin("select title from route_items where event_id = $1 and status <> 'cancelled' order by sort_order", [id])).rows.map((r) => r.title);
      expect(titles).toEqual(["Montaje", "Apertura", "Desmontaje"]);
      await admin("update route_items set actual_start = now() where event_id = $1 and title = 'Montaje'", [id]);
      expect(await errorOf(backend, "select public.replace_route_from_proposal($1, $2::jsonb)", [id, proposal])).toMatch(/ya empezó/);
    });
  });
});

describe("Una sola entrada de cambios", () => {
  it("cualquier cambio queda clasificado por urgencia, en la bitácora y con su alerta", async () => {
    await scenario(async ({ admin, asUser }) => {
      await admin("update events set starts_at = $2, ends_at = $3 where id = $1", [EVENT, hoursFromNow(10), hoursFromNow(20)]);
      const producer = asUser(USERS.producer);
      expect(await errorOf(producer, CHANGE, [EVENT, "personal", "Cambio en el personal", "persona", "  "])).toMatch(/Cuenta en una línea/);
      const r = (await producer(CHANGE, [EVENT, "personal", "Cambio en el personal", "persona", "Ya no va el chofer 1, va el chofer 2"])).rows[0].r;
      expect(r.window).toBe("24h");
      const row = (await admin("select kind, source_kind, time_window from emergency_changes where id = $1", [r.id])).rows[0];
      expect(row).toEqual({ kind: "persona", source_kind: "personal", time_window: "24h" });
      expect((await admin("select level from alerts where entity_id = $1", [r.id])).rows[0].level).toBe(2);
      expect(await errorOf(asUser(USERS.viewer), CHANGE, [EVENT, "otro", "Otra", "otro", "x"])).toMatch(/No tienes permiso/);
    });
  });

  it("una red flag sin correo configurado no falla", async () => {
    await scenario(async ({ admin, asUser }) => {
      await asUser(USERS.backend)("select public.raise_alert($1, 4, 'Prueba de red flag', 'Detalle', null, null)", [EVENT]);
      expect((await admin("select count(*)::int as n from alert_emails")).rows[0].n).toBe(0);
    });
  });
});
