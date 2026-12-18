// Pieza 51 · After Party: el plan de la fiesta (decisión 161): cuánto lleva cada uno, sin repetir, qué se arma, la votación y la invitación.
// Cada prueba corre en una transacción que se deshace al final. Se corre con `npm run test:db`.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";

const ORG = "00000000-0000-0000-0000-000000000001";
const EVENT = "00000000-0000-0000-0000-0000000000e1";
const USERS = {
  producer: "00000000-0000-0000-0000-0000000000a1",
  backend: "00000000-0000-0000-0000-0000000000a2",
  viewer: "00000000-0000-0000-0000-0000000000a3",
  outsider: "00000000-0000-0000-0000-000000009903",
  admin: "00000000-0000-0000-0000-000000004801",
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

const VIEW = "select public.ap_party_view($1) as v";
const ADD = "select public.ap_party_add_item($1, $2, $3, $4, $5) as id";

/** Prende el PLUS y el productor general abre la fiesta. Suma al productor y a un invitado sin cuenta; los tres confirman. */
async function party(admin: Q, asUser: (id: string) => Q) {
  await admin("insert into after_party_settings (organization_id, enabled) values ($1, true)", [ORG]);
  await asUser(USERS.backend)("select public.ap_open_party($1, now() + interval '2 days', 'Casa de Lucho', 'Traigan abrigo')", [EVENT]);
  const producer = (await asUser(USERS.backend)("select public.ap_add_member($1, $2, null, null, 'registra') as id", [EVENT, USERS.producer])).rows[0].id as string;
  const guest = (await asUser(USERS.backend)("select public.ap_add_member($1, null, 'Daniel', '999111222', 'registra') as id", [EVENT])).rows[0].id as string;
  const backend = (await admin("select id from after_party_members where event_id = $1 and profile_id = $2", [EVENT, USERS.backend])).rows[0].id as string;
  // Los gastos se reparten entre quienes confirmaron: aquí van los tres.
  await asUser(USERS.producer)("select public.ap_party_rsvp($1, true)", [producer]);
  await asUser(USERS.backend)("select public.ap_party_rsvp($1, true)", [guest]);
  return { backend, producer, guest };
}

describe("After Party · el plan de la fiesta", () => {
  it("cada cosa lleva cuánto y para cuántos alcanza, y quien la suma puede tomarla de una vez", async () => {
    await scenario(async ({ admin, asUser }) => {
      const p = await party(admin, asUser);
      const id = (await asUser(USERS.producer)(ADD, [EVENT, "Chelas", "2 cajas", 8, true])).rows[0].id;
      await asUser(USERS.backend)("select public.ap_party_add_item($1, $2)", [EVENT, "Hielo"]);
      const v = (await asUser(USERS.backend)(VIEW, [EVENT])).rows[0].v;
      expect(v.items).toMatchObject([
        { title: "Chelas", qty: "2 cajas", serves: 8, taken_by: p.producer },
        { title: "Hielo", qty: null, serves: null, taken_by: null },
      ]);
      // Quien lo lleva ajusta cuánto; otro invitado no.
      await asUser(USERS.producer)("select public.ap_party_set_item($1, $2, $3)", [id, "3 cajas", 12]);
      expect((await admin("select qty, serves from party_items where id = $1", [id])).rows[0]).toEqual({ qty: "3 cajas", serves: 12 });
      const hielo = (await admin("select id from party_items where title = 'Hielo'")).rows[0].id;
      expect(await errorOf(asUser(USERS.producer), "select public.ap_party_set_item($1, $2, $3)", [hielo, "5", 5])).toMatch(/quien lo lleva, quien lo puso o quien organiza/);
      expect(await errorOf(asUser(USERS.producer), ADD, [EVENT, "Pan", null, 0, false])).toMatch(/entre 1 y 500/);
    });
  });

  it("nadie repite el pedido: el mismo nombre no entra dos veces y el aviso dice quién lo lleva", async () => {
    await scenario(async ({ admin, asUser }) => {
      await party(admin, asUser);
      await asUser(USERS.backend)(ADD, [EVENT, "Pollo a la brasa", "2 pollos", 8, true]);
      const again = await errorOf(asUser(USERS.producer), ADD, [EVENT, "  pollo A LA brasa ", null, null, true]);
      expect(again).toMatch(/ya está en la lista: lo lleva/);
      await asUser(USERS.backend)(ADD, [EVENT, "Hielo", null, null, false]);
      expect(await errorOf(asUser(USERS.producer), ADD, [EVENT, "hielo", null, null, false])).toMatch(/sigue libre: tómalo ahí/);
      expect((await admin("select count(*)::int as n from party_items where event_id = $1", [EVENT])).rows[0].n).toBe(2);
      // La base lo impide aunque dos lo intenten a la vez: el índice no deja dos filas con el mismo nombre.
      expect(await errorOf(admin, "insert into party_items (event_id, title) values ($1, ' HIELO ')", [EVENT])).toMatch(/party_items_one_per_name/);
    });
  });

  it("el plan lo define quien organiza, o lo vota el equipo: un voto por invitado", async () => {
    await scenario(async ({ admin, asUser }) => {
      await party(admin, asUser);
      expect(await errorOf(asUser(USERS.producer), "select public.ap_party_set_style($1, 'parrilla')", [EVENT])).toMatch(/lo define quien organiza/);
      expect(await errorOf(asUser(USERS.producer), "select public.ap_party_vote($1, 'parrilla')", [EVENT])).toMatch(/votación está cerrada/);
      expect(await errorOf(asUser(USERS.producer), "select public.ap_party_open_vote($1, true)", [EVENT])).toMatch(/la abre quien organiza/);

      await asUser(USERS.backend)("select public.ap_party_open_vote($1, true)", [EVENT]);
      await asUser(USERS.producer)("select public.ap_party_vote($1, 'parrilla')", [EVENT]);
      await asUser(USERS.producer)("select public.ap_party_vote($1, 'piqueo')", [EVENT]); // cambia su voto
      await asUser(USERS.backend)("select public.ap_party_vote($1, 'piqueo')", [EVENT]);
      expect(await errorOf(asUser(USERS.backend), "select public.ap_party_vote($1, 'Lo Que Sea')", [EVENT])).toMatch(/Ese plan no existe/);
      expect(await errorOf(asUser(USERS.outsider), "select public.ap_party_vote($1, 'piqueo')", [EVENT])).toMatch(/No estás invitado/);
      let v = (await asUser(USERS.producer)(VIEW, [EVENT])).rows[0].v;
      expect(v).toMatchObject({ vote_open: true, style: null, my_vote: "piqueo", votes: [{ style: "piqueo", n: 2 }] });

      await asUser(USERS.backend)("select public.ap_party_set_style($1, 'piqueo')", [EVENT]);
      v = (await asUser(USERS.producer)(VIEW, [EVENT])).rows[0].v;
      expect(v).toMatchObject({ vote_open: false, style: "piqueo" });
      // Al abrir otra votación se empieza de cero.
      await asUser(USERS.backend)("select public.ap_party_open_vote($1, true)", [EVENT]);
      expect((await asUser(USERS.producer)(VIEW, [EVENT])).rows[0].v.votes).toEqual([]);
    });
  });

  it("la invitación la escribe quien organiza y la lectura trae los datos del evento, sin datos de nadie", async () => {
    await scenario(async ({ admin, asUser }) => {
      await party(admin, asUser);
      expect(await errorOf(asUser(USERS.producer), "select public.ap_party_set_invite($1, 'Vengan')", [EVENT])).toMatch(/la escribe quien organiza/);
      expect(await errorOf(asUser(USERS.backend), "select public.ap_party_set_invite($1, $2)", [EVENT, "x".repeat(601)])).toMatch(/600 letras/);
      await asUser(USERS.backend)("select public.ap_party_set_invite($1, '  Nos lo merecemos.  ')", [EVENT]);
      const v = (await asUser(USERS.producer)(VIEW, [EVENT])).rows[0].v;
      expect(v.invite_text).toBe("Nos lo merecemos.");
      expect(v.facts).toMatchObject({ event: "Convención anual · Lima", days: 1, activities: 6 });
      expect(v.facts.team).toBeGreaterThan(1);
      expect(Object.keys(v.facts).sort()).toEqual(["activities", "days", "event", "team"]);
      await asUser(USERS.backend)("select public.ap_party_set_invite($1, '')", [EVENT]);
      expect((await asUser(USERS.producer)(VIEW, [EVENT])).rows[0].v.invite_text).toBeNull();
    });
  });

  it("el invitado sin cuenta ve la fiesta en su enlace: día, lugar, quién va y qué lleva cada uno", async () => {
    await scenario(async ({ admin, asUser, anon }) => {
      const p = await party(admin, asUser);
      await asUser(USERS.backend)("select public.ap_party_set_style($1, 'pollada')", [EVENT]);
      await asUser(USERS.backend)(ADD, [EVENT, "Pollo a la brasa", "2 pollos", 8, true]);
      await admin("update party_items set taken_by = $2 where event_id = $1", [EVENT, p.guest]);
      const token = (await admin("select access_token from after_party_members where id = $1", [p.guest])).rows[0].access_token;
      const v = (await anon("select public.ap_member_view($1) as v", [token])).rows[0].v;
      expect(v.party).toMatchObject({ place: "Casa de Lucho", note: "Traigan abrigo", style: "pollada", rsvp: "voy", timezone: "America/Lima" });
      expect(v.party.going).toHaveLength(3);
      expect(v.party.items).toEqual([{ title: "Pollo a la brasa", qty: "2 pollos", mine: true, who: "Daniel" }]);
      expect(v.party.facts.event).toBe("Convención anual · Lima");
      expect((await anon("select public.ap_member_view($1) as v", ["00000000-0000-0000-0000-00000000dead"])).rows[0].v).toBeNull();
    });
  });

  it("en modo cierre el enlace sigue como antes y el plan no se toca", async () => {
    await scenario(async ({ admin, asUser, anon }) => {
      await admin("insert into after_party_settings (organization_id, enabled, mode) values ($1, true, 'cierre')", [ORG]);
      await admin("update events set status = 'closed' where id = $1", [EVENT]);
      if ((await admin("select 1 from after_parties where event_id = $1", [EVENT])).rowCount === 0) await asUser(USERS.backend)("select public.ap_open($1)", [EVENT]);
      const guest = (await asUser(USERS.backend)("select public.ap_add_member($1, null, 'Daniel', '999111222', 'registra') as id", [EVENT])).rows[0].id;
      const token = (await admin("select access_token from after_party_members where id = $1", [guest])).rows[0].access_token;
      const v = (await anon("select public.ap_member_view($1) as v", [token])).rows[0].v;
      expect(v.party).toBeNull();
      expect(v.name).toBe("Daniel");
      expect(await errorOf(asUser(USERS.backend), "select public.ap_party_set_style($1, 'parrilla')", [EVENT])).toMatch(/no está en modo fiesta/);
      expect(await errorOf(asUser(USERS.backend), ADD, [EVENT, "Hielo", null, null, false])).toMatch(/no está en modo fiesta/);
    });
  });

  it("al cerrar la fiesta el plan queda como archivo", async () => {
    await scenario(async ({ admin, asUser }) => {
      await party(admin, asUser);
      await admin("update after_parties set status = 'cerrado', closed_at = now() where event_id = $1", [EVENT]);
      expect(await errorOf(asUser(USERS.backend), "select public.ap_party_set_style($1, 'parrilla')", [EVENT])).toMatch(/ya se cerró/);
      expect(await errorOf(asUser(USERS.backend), ADD, [EVENT, "Hielo", null, null, false])).toMatch(/ya se cerró/);
      expect(await errorOf(asUser(USERS.backend), "select public.ap_party_set_invite($1, 'Hola')", [EVENT])).toMatch(/ya se cerró/);
    });
  });

  it("la plantilla de la invitación la elige quien organiza y llega a todos, también al enlace sin cuenta (pieza 52)", async () => {
    await scenario(async ({ admin, asUser, anon }) => {
      const p = await party(admin, asUser);
      expect((await asUser(USERS.producer)(VIEW, [EVENT])).rows[0].v.invite_template).toBe("");
      expect(await errorOf(asUser(USERS.producer), "select public.ap_party_set_template($1, 'chelas')", [EVENT])).toMatch(/la arma quien organiza/);
      expect(await errorOf(asUser(USERS.backend), "select public.ap_party_set_template($1, 'No Existe')", [EVENT])).toMatch(/Esa plantilla no existe/);
      await asUser(USERS.backend)("select public.ap_party_set_template($1, 'chelas')", [EVENT]);
      expect((await asUser(USERS.producer)(VIEW, [EVENT])).rows[0].v.invite_template).toBe("chelas");
      const token = (await admin("select access_token from after_party_members where id = $1", [p.guest])).rows[0].access_token;
      expect((await anon("select public.ap_member_view($1) as v", [token])).rows[0].v.party.invite_template).toBe("chelas");
      await asUser(USERS.backend)("select public.ap_party_set_template($1, null)", [EVENT]);
      expect((await asUser(USERS.producer)(VIEW, [EVENT])).rows[0].v.invite_template).toBe("");
    });
  });
});
