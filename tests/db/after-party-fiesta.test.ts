// Pieza 50 · After Party en modo fiesta (decisión 160): la reunión privada del equipo y sus cuentas entre amigos.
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
const SPEND = "select public.ap_party_add_expense($1, $2::jsonb) as id";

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

describe("La fiesta se abre cuando el productor general quiere", () => {
  it("necesita el PLUS, la abre solo el productor general, con el evento sin cerrar, y entra solo él", async () => {
    await scenario(async ({ admin, asUser }) => {
      expect(await errorOf(asUser(USERS.backend), "select public.ap_open_party($1, null, null, null)", [EVENT])).toMatch(/PLUS/);
      await admin("insert into after_party_settings (organization_id, enabled) values ($1, true)", [ORG]);
      expect(await errorOf(asUser(USERS.producer), "select public.ap_open_party($1, null, null, null)", [EVENT])).toMatch(/productor general/);
      expect((await admin("select status from events where id = $1", [EVENT])).rows[0].status).not.toBe("closed");
      await asUser(USERS.backend)("select public.ap_open_party($1, null, 'Casa de Lucho', null)", [EVENT]);
      const ap = (await admin("select mode, party_place from after_parties where event_id = $1", [EVENT])).rows[0];
      expect(ap).toMatchObject({ mode: "fiesta", party_place: "Casa de Lucho" });
      const rows = (await admin("select kind, ap_role, rsvp, profile_id from after_party_members where event_id = $1", [EVENT])).rows;
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ kind: "persona", ap_role: "aprueba", rsvp: "voy", profile_id: USERS.backend });
      expect(await errorOf(asUser(USERS.backend), "select public.ap_open_party($1, null, null, null)", [EVENT])).toMatch(/ya tiene/);
    });
  });

  it("quien no está invitado no ve nada: ni el productor del evento, ni el cliente, ni alguien ajeno", async () => {
    await scenario(async ({ admin, asUser }) => {
      await admin("insert into after_party_settings (organization_id, enabled) values ($1, true)", [ORG]);
      await asUser(USERS.backend)("select public.ap_open_party($1, null, null, null)", [EVENT]);
      for (const who of [USERS.producer, USERS.viewer, USERS.outsider]) {
        expect((await asUser(who)(VIEW, [EVENT])).rows[0].v).toBeNull();
        expect((await asUser(who)("select count(*)::int n from after_party_members")).rows[0].n).toBe(0);
        expect(await errorOf(asUser(who), SPEND, [EVENT, JSON.stringify({ what: "Hielo", amount: 20 })])).toMatch(/invitado/);
      }
    });
  });

  it("con el modo fiesta, cerrar el evento no abre el cierre de cuentas; con el modo cierre, sí", async () => {
    await scenario(async ({ admin }) => {
      await admin("insert into after_party_settings (organization_id, enabled) values ($1, true)", [ORG]);
      await admin("update events set status = 'closed', closed_at = now() where id = $1", [EVENT]);
      expect((await admin("select count(*)::int n from after_parties")).rows[0].n).toBe(0);
    });
    await scenario(async ({ admin, asUser }) => {
      expect(await errorOf(asUser(USERS.backend), "select public.ap_save_settings($1, $2::jsonb)", [ORG, JSON.stringify({ mode: "otro" })])).toMatch(/fiesta o cierre/);
      await admin("insert into after_party_settings (organization_id, enabled, mode) values ($1, true, 'cierre')", [ORG]);
      await admin("update events set status = 'closed', closed_at = now() where id = $1", [EVENT]);
      expect((await admin("select mode from after_parties where event_id = $1", [EVENT])).rows[0].mode).toBe("cierre");
    });
  });
});

describe("Invitados y confirmación", () => {
  it("cada quien confirma lo suyo; por la invitada sin cuenta confirma quien organiza", async () => {
    await scenario(async ({ admin, asUser }) => {
      const m = await party(admin, asUser);
      await asUser(USERS.producer)("select public.ap_party_rsvp($1, true)", [m.producer]);
      expect(await errorOf(asUser(USERS.producer), "select public.ap_party_rsvp($1, true)", [m.guest])).toMatch(/lo suyo/);
      await asUser(USERS.backend)("select public.ap_party_rsvp($1, false)", [m.guest]);
      const v = (await asUser(USERS.producer)(VIEW, [EVENT])).rows[0].v;
      const rsvp = Object.fromEntries(v.members.map((x: { id: string; rsvp: string | null }) => [x.id, x.rsvp]));
      expect(rsvp).toEqual({ [m.backend]: "voy", [m.producer]: "voy", [m.guest]: "no_voy" });
      // El enlace de quien no tiene cuenta solo lo ve quien organiza.
      expect(v.members.every((x: { token: string | null }) => x.token === null)).toBe(true);
      const mine = (await asUser(USERS.backend)(VIEW, [EVENT])).rows[0].v;
      expect(mine.members.find((x: { id: string }) => x.id === m.guest).token).toBeTruthy();
    });
  });
});

describe("¿Qué llevo? y traslados", () => {
  it("uno se apunta, otro no se lo puede quitar, y al comprarlo queda enlazado a su gasto", async () => {
    await scenario(async ({ admin, asUser }) => {
      const m = await party(admin, asUser);
      const p = asUser(USERS.producer);
      const item = (await p("select public.ap_party_add_item($1, 'Hielo') as id", [EVENT])).rows[0].id;
      await p("select public.ap_party_take_item($1, true)", [item]);
      expect(await errorOf(asUser(USERS.backend), "select public.ap_party_take_item($1, true)", [item])).toMatch(/otra persona/);
      const id = (await p(SPEND, [EVENT, JSON.stringify({ what: "Hielo", amount: 30, category: "Hielo y descartables", payment_method: "Efectivo", item_id: item })])).rows[0].id;
      const row = (await admin("select taken_by, expense_id from party_items where id = $1", [item])).rows[0];
      expect(row).toMatchObject({ taken_by: m.producer, expense_id: id });
      expect(await errorOf(p, "select public.ap_party_remove_item($1)", [item])).toMatch(/ya se compró/);
    });
  });

  it("cada quien se apunta como conductor; a cada persona la recoge una sola", async () => {
    await scenario(async ({ admin, asUser }) => {
      const m = await party(admin, asUser);
      await asUser(USERS.producer)("select public.ap_party_add_ride($1, null, $2, 'Hotel del centro')", [EVENT, m.guest]);
      expect(await errorOf(asUser(USERS.producer), "select public.ap_party_add_ride($1, $2, $3, null)", [EVENT, m.backend, m.guest])).toMatch(/quien organiza/);
      await asUser(USERS.backend)("select public.ap_party_add_ride($1, null, $2, null)", [EVENT, m.guest]);
      const rides = (await admin("select driver_id, rider_id from party_rides where event_id = $1", [EVENT])).rows;
      expect(rides).toEqual([{ driver_id: m.backend, rider_id: m.guest }]);
    });
  });
});

describe("Gastos entre amigos", () => {
  it("se anotan y valen: sin comprobante ni aprobación, repartidos entre los que van", async () => {
    await scenario(async ({ admin, asUser }) => {
      const m = await party(admin, asUser);
      await asUser(USERS.producer)("select public.ap_party_rsvp($1, true)", [m.producer]);
      await asUser(USERS.backend)("select public.ap_party_rsvp($1, false)", [m.guest]);
      expect(await errorOf(asUser(USERS.producer), SPEND, [EVENT, JSON.stringify({ amount: 90 })])).toMatch(/qué se compró/);
      const id = (await asUser(USERS.producer)(SPEND, [EVENT, JSON.stringify({ what: "Pollo a la brasa", amount: 90, category: "Comida", payment_method: "Yape" })])).rows[0].id;
      const e = (await admin("select status, doc_type, receipt_path, igv_amount::float igv, comment, paid_by from expenses where id = $1", [id])).rows[0];
      expect(e).toMatchObject({ status: "aprobado", doc_type: "sin_comprobante", receipt_path: null, igv: 0, comment: "Pollo a la brasa", paid_by: m.producer });
      const shares = (await admin("select member_id, amount::float amount from expense_shares where expense_id = $1 order by amount", [id])).rows;
      expect(shares.map((s) => s.member_id).sort()).toEqual([m.backend, m.producer].sort());
      expect(shares.map((s) => s.amount)).toEqual([45, 45]);
    });
  });

  it("todos los invitados ven todos los gastos y todos los saldos", async () => {
    await scenario(async ({ admin, asUser }) => {
      const m = await party(admin, asUser);
      await asUser(USERS.backend)(SPEND, [EVENT, JSON.stringify({ what: "DJ", amount: 300, category: "Chanchita", payment_method: "Transferencia" })]);
      const v = (await asUser(USERS.producer)(VIEW, [EVENT])).rows[0].v;
      expect(v.expenses).toHaveLength(1);
      expect(v.balances).toHaveLength(3);
      const bal = Object.fromEntries(v.balances.map((b: { member: string; balance: number }) => [b.member, Number(b.balance)]));
      expect(bal[m.backend]).toBe(200);
      expect(bal[m.producer]).toBe(-100);
      expect(bal[m.guest]).toBe(-100);
      expect((await asUser(USERS.producer)("select count(*)::int n from expenses where event_id = $1", [EVENT])).rows[0].n).toBe(1);
    });
  });

  it("quien no toma no paga los tragos: el reparto se puede elegir; y solo quien organiza anota por otro", async () => {
    await scenario(async ({ admin, asUser }) => {
      const m = await party(admin, asUser);
      const id = (await asUser(USERS.producer)(SPEND, [EVENT, JSON.stringify({ what: "Tragos", amount: 100, category: "Bebidas", payment_method: "Plin", members: [m.producer, m.backend] })])).rows[0].id;
      expect((await admin("select count(*)::int n from expense_shares where expense_id = $1", [id])).rows[0].n).toBe(2);
      expect(await errorOf(asUser(USERS.producer), SPEND, [EVENT, JSON.stringify({ what: "Taxi", amount: 20, paid_by: m.backend })])).toMatch(/pagaste tú/);
      await asUser(USERS.backend)(SPEND, [EVENT, JSON.stringify({ what: "Taxi de Daniel", amount: 20, category: "Movilidad", paid_by: m.guest })]);
    });
  });

  it("a quien no confirmó no se le cobra", async () => {
    await scenario(async ({ admin, asUser }) => {
      const m = await party(admin, asUser);
      const late = (await asUser(USERS.backend)("select public.ap_add_member($1, null, 'Rosa', null, 'registra') as id", [EVENT])).rows[0].id;
      const id = (await asUser(USERS.backend)(SPEND, [EVENT, JSON.stringify({ what: "Hielo", amount: 30 })])).rows[0].id;
      const shares = (await admin("select member_id from expense_shares where expense_id = $1", [id])).rows.map((r) => r.member_id);
      expect(shares).not.toContain(late);
      expect(shares.sort()).toEqual([m.backend, m.producer, m.guest].sort());
    });
  });

  it("un gasto mal anotado lo anula quien lo anotó o quien organiza, con motivo", async () => {
    await scenario(async ({ admin, asUser }) => {
      await party(admin, asUser);
      const id = (await asUser(USERS.backend)(SPEND, [EVENT, JSON.stringify({ what: "Hielo", amount: 25 })])).rows[0].id;
      expect(await errorOf(asUser(USERS.producer), "select public.ap_party_void_expense($1, 'me equivoqué')", [id])).toMatch(/quien lo anotó/);
      expect(await errorOf(asUser(USERS.backend), "select public.ap_party_void_expense($1, 'no')", [id])).toMatch(/por qué/);
      await asUser(USERS.backend)("select public.ap_party_void_expense($1, 'Lo anoté dos veces')", [id]);
      expect((await admin("select status from expenses where id = $1", [id])).rows[0].status).toBe("anulado");
    });
  });
});

describe("Cuentas claras y cierre", () => {
  it("cada quien anota lo que pagó, confirma quien recibe, y se cierra con todos en cero", async () => {
    await scenario(async ({ admin, asUser }) => {
      const m = await party(admin, asUser);
      await asUser(USERS.backend)(SPEND, [EVENT, JSON.stringify({ what: "DJ", amount: 300, category: "Chanchita", payment_method: "Transferencia" })]);
      const sugg = (await asUser(USERS.producer)(VIEW, [EVENT])).rows[0].v.suggestions;
      expect(sugg).toHaveLength(2);
      expect(sugg.every((x: { to: string; amount: number }) => x.to === m.backend && Number(x.amount) === 100)).toBe(true);
      expect(await errorOf(asUser(USERS.backend), "select public.ap_party_close($1)", [EVENT])).toMatch(/pendientes/);
      // Sin constancia: entre amigos basta anotarlo.
      const pay = (await asUser(USERS.producer)("select public.ap_party_pay($1, null, $2, 100, 'Yape', null) as id", [EVENT, m.backend])).rows[0].id;
      expect(await errorOf(asUser(USERS.producer), "select public.ap_party_pay($1, $2, $3, 100, 'Yape', null)", [EVENT, m.guest, m.backend])).toMatch(/haces tú/);
      expect(await errorOf(asUser(USERS.producer), "select public.ap_party_confirm($1)", [pay])).toMatch(/quien lo recibe/);
      await asUser(USERS.backend)("select public.ap_party_confirm($1)", [pay]);
      // Por el invitado sin cuenta anota quien organiza.
      await asUser(USERS.backend)("select public.ap_party_pay($1, $2, $3, 100, 'Efectivo', 'Me lo dio en la fiesta')", [EVENT, m.guest, m.backend]);
      expect(await errorOf(asUser(USERS.producer), "select public.ap_party_close($1)", [EVENT])).toMatch(/quien lo organiza/);
      await asUser(USERS.backend)("select public.ap_party_close($1)", [EVENT]);
      const v = (await asUser(USERS.producer)(VIEW, [EVENT])).rows[0].v;
      expect(v.status).toBe("cerrado");
      expect(await errorOf(asUser(USERS.producer), SPEND, [EVENT, JSON.stringify({ what: "Algo más", amount: 10 })])).toMatch(/ya se cerró/);
    });
  });

  it("no hay plazo ni informe al cliente", async () => {
    await scenario(async ({ admin, asUser }) => {
      await party(admin, asUser);
      expect((await admin("select deadline_at = 'infinity' ok from after_parties where event_id = $1", [EVENT])).rows[0].ok).toBe(true);
      expect((await admin("select count(*)::int n from alerts where rule_key = 'after_party_deadline'")).rows[0].n).toBe(0);
      expect(await errorOf(asUser(USERS.backend), "select public.ap_send_report($1)", [EVENT])).toBeTruthy();
      expect((await admin("select count(*)::int n from closing_reports where event_id = $1", [EVENT])).rows[0].n).toBe(0);
    });
  });
});

describe("Chequeo de piezas", () => {
  it("la pieza 50 aparece instalada", async () => {
    await scenario(async ({ asUser }) => {
      const rows = (await asUser(USERS.backend)("select piece, installed from public.mando_check() where piece = 50")).rows;
      expect(rows).toEqual([{ piece: 50, installed: true }]);
    });
  });
});
