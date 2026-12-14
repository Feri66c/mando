// Pieza 48 · MANDO After Party (decisión 151).
// Cada prueba corre en una transacción que se deshace al final. Se corre con `npm run test:db`.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";

const ORG = "00000000-0000-0000-0000-000000000001";
const EVENT = "00000000-0000-0000-0000-0000000000e1";
const PROVIDER = "00000000-0000-0000-0000-0000000000c1";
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

const ADD = "select public.ap_add_expense($1, $2::jsonb) as id";
const SUMMARY = "select public.ap_summary($1) as s";
const receipt = (name: string) => `${EVENT}/${name}.jpg`;

/** Prende el PLUS, crea a la persona de administración y cierra el evento: el After Party se abre solo. */
async function open(admin: Q) {
  // Modo cierre (pieza 50): el modo por defecto es fiesta, que no se abre sola al cerrar el evento.
  await admin("insert into after_party_settings (organization_id, enabled, mode) values ($1, true, 'cierre')", [ORG]);
  await admin("insert into auth.users (id, email, raw_user_meta_data) values ($1, 'admin@mando.test', '{\"full_name\":\"Administración\"}')", [USERS.admin]);
  await admin("insert into organization_members (organization_id, profile_id, is_admin) values ($1, $2, false)", [ORG, USERS.admin]);
  await admin("update events set status = 'closed', closed_at = now() where id = $1", [EVENT]);
}

async function members(admin: Q) {
  const rows = (await admin("select id, kind, profile_id from after_party_members where event_id = $1", [EVENT])).rows;
  const by = (kind: string, profile?: string) => rows.find((r) => r.kind === kind && (!profile || r.profile_id === profile))!.id as string;
  return { empresa: by("empresa"), cliente: by("cliente"), producer: by("persona", USERS.producer), backend: by("persona", USERS.backend) };
}

function expense(extra: Record<string, unknown>) {
  return JSON.stringify({
    amount: 354,
    category: "Transporte y logística",
    payment_method: "Yape",
    doc_type: "factura",
    receipt_path: receipt(crypto.randomUUID()),
    ...extra,
  });
}

describe("Se abre solo cuando el evento termina, si la empresa tiene el PLUS", () => {
  it("sin PLUS no se abre; con PLUS entra el equipo, la empresa y el cliente (que no ve nada)", async () => {
    await scenario(async ({ admin, asUser }) => {
      await admin("update events set status = 'closed' where id = $1", [EVENT]);
      expect((await admin("select count(*)::int n from after_parties")).rows[0].n).toBe(0);
      expect(await errorOf(asUser(USERS.backend), "select public.ap_open($1)", [EVENT])).toMatch(/PLUS/);
      await admin("insert into after_party_settings (organization_id, enabled) values ($1, true)", [ORG]);
      expect(await errorOf(asUser(USERS.producer), "select public.ap_open($1)", [EVENT])).toMatch(/productor general/);
      await asUser(USERS.backend)("select public.ap_open($1)", [EVENT]);
      const rows = (await admin("select kind, ap_role, profile_id from after_party_members where event_id = $1 order by kind, ap_role", [EVENT])).rows;
      expect(rows.map((r) => `${r.kind}:${r.ap_role ?? ""}`)).toEqual(["cliente:", "empresa:", "persona:aprueba", "persona:registra"]);
      expect(rows.some((r) => r.profile_id === USERS.viewer)).toBe(false);
      const deadline = (await admin("select extract(epoch from deadline_at - opened_at)::int / 3600 h from after_parties")).rows[0].h;
      expect(deadline).toBe(72);
      // El cliente y alguien ajeno no entran.
      expect((await asUser(USERS.viewer)(SUMMARY, [EVENT])).rows[0].s.role).toBeNull();
      expect((await asUser(USERS.outsider)(SUMMARY, [EVENT])).rows[0].s.role).toBeNull();
      expect((await asUser(USERS.viewer)("select count(*)::int n from after_party_members")).rows[0].n).toBe(0);
    });
  });
});

describe("El libro del evento", () => {
  it("un gasto con factura queda por aprobar con su IGV; lo chico con comprobante se aprueba solo", async () => {
    await scenario(async ({ admin, asUser }) => {
      await open(admin);
      const p = asUser(USERS.producer);
      const id = (await p(ADD, [EVENT, expense({})])).rows[0].id;
      const e = (await admin("select number, status, igv_amount::float igv, amount_pen::float pen from expenses where id = $1", [id])).rows[0];
      expect(e).toMatchObject({ number: 1, status: "por_aprobar", igv: 54, pen: 354 });
      const small = (await p(ADD, [EVENT, expense({ amount: 80, doc_type: "boleta" })])).rows[0].id;
      expect((await admin("select status from expenses where id = $1", [small])).rows[0].status).toBe("aprobado");
      expect((await admin("select action from expense_history where expense_id = $1 order by id", [small])).rows.map((r) => r.action)).toEqual(["creó", "aprobado solo"]);
      // Quien aprueba no se espera a sí mismo.
      const own = (await asUser(USERS.backend)(ADD, [EVENT, expense({ amount: 2400 })])).rows[0].id;
      expect((await admin("select status from expenses where id = $1", [own])).rows[0].status).toBe("aprobado");
    });
  });

  it("valida comprobante, tope sin comprobante, categoría, medio de pago y quién pagó", async () => {
    await scenario(async ({ admin, asUser }) => {
      await open(admin);
      const m = await members(admin);
      const p = asUser(USERS.producer);
      expect(await errorOf(p, ADD, [EVENT, expense({ receipt_path: null })])).toMatch(/foto del comprobante/);
      expect(await errorOf(p, ADD, [EVENT, expense({ doc_type: "sin_comprobante", receipt_path: null, amount: 60, declaration: true, comment: "Propina" })])).toMatch(/hasta S\/ 50/);
      expect(await errorOf(p, ADD, [EVENT, expense({ doc_type: "sin_comprobante", receipt_path: null, amount: 30 })])).toMatch(/declaración/);
      expect(await errorOf(p, ADD, [EVENT, expense({ doc_type: "sin_comprobante", receipt_path: null, amount: 30, declaration: true, comment: "Hielo en bodega sin boleta" })])).toBeNull();
      expect(await errorOf(p, ADD, [EVENT, expense({ category: "Fiesta" })])).toMatch(/categoría/);
      expect(await errorOf(p, ADD, [EVENT, expense({ payment_method: "Bitcoin" })])).toMatch(/medio de pago/);
      expect(await errorOf(p, ADD, [EVENT, expense({ paid_by: m.backend })])).toMatch(/pagaste tú o la empresa/);
      expect(await errorOf(p, ADD, [EVENT, expense({ paid_by: m.empresa })])).toBeNull();
      expect(await errorOf(p, ADD, [EVENT, expense({ receipt_path: "otro-evento/x.jpg" })])).toMatch(/no es de este evento/);
      expect(await errorOf(p, ADD, [EVENT, expense({ currency: "USD" })])).toMatch(/tipo de cambio/);
      const usd = (await p(ADD, [EVENT, expense({ currency: "USD", amount: 100, fx_rate: 3.75 })])).rows[0].id;
      expect((await admin("select amount_pen::float v from expenses where id = $1", [usd])).rows[0].v).toBe(375);
    });
  });

  it("reparte en partes iguales, montos o porcentajes y cuadra los céntimos; lo del cliente pide motivo", async () => {
    await scenario(async ({ admin, asUser }) => {
      await open(admin);
      const m = await members(admin);
      const b = asUser(USERS.backend);
      const eq = (await b(ADD, [EVENT, expense({ amount: 100, split_method: "igual", shares: [{ member: m.empresa }, { member: m.producer }, { member: m.backend }] })])).rows[0].id;
      const shares = (await admin("select member_id, amount::float a from expense_shares where expense_id = $1", [eq])).rows;
      expect(shares.reduce((s, r) => s + r.a, 0)).toBeCloseTo(100, 2);
      expect(shares.find((r) => r.member_id === m.empresa)!.a).toBe(33.34);
      expect(await errorOf(b, ADD, [EVENT, expense({ amount: 100, split_method: "porcentaje", shares: [{ member: m.empresa, value: 60 }, { member: m.producer, value: 30 }] })])).toMatch(/deben sumar 100/);
      expect(await errorOf(b, ADD, [EVENT, expense({ amount: 100, split_method: "monto", shares: [{ member: m.empresa, value: 60 }, { member: m.producer, value: 30 }] })])).toMatch(/Los montos suman/);
      expect(await errorOf(b, ADD, [EVENT, expense({ amount: 1200, split_method: "porcentaje", shares: [{ member: m.empresa, value: 60 }, { member: m.cliente, value: 40 }] })])).toMatch(/motivo/);
      const re = (await b(ADD, [EVENT, expense({ amount: 1200, split_method: "porcentaje", comment: "Pantalla extra que pidió el cliente", shares: [{ member: m.empresa, value: 60 }, { member: m.cliente, value: 40 }] })])).rows[0].id;
      const r = (await admin("select reimbursable, (select amount::float from expense_shares where expense_id = e.id and member_id = $2) c from expenses e where id = $1", [re, m.cliente])).rows[0];
      expect(r).toEqual({ reimbursable: true, c: 480 });
    });
  });
});

describe("Privado: cada quien ve lo suyo según su papel", () => {
  it("quien registra no ve gastos ajenos; quien aprueba ve todo; quien paga ve lo aprobado", async () => {
    await scenario(async ({ admin, asUser }) => {
      await open(admin);
      await asUser(USERS.backend)("select public.ap_add_member($1, $2, null, null, 'paga')", [EVENT, USERS.admin]);
      const m = await members(admin);
      await asUser(USERS.producer)(ADD, [EVENT, expense({ comment: "mío" })]);
      await asUser(USERS.backend)(ADD, [EVENT, expense({ amount: 900, comment: "solo de la empresa" })]);
      await asUser(USERS.backend)(ADD, [EVENT, expense({ amount: 50, comment: "conmigo", split_method: "igual", shares: [{ member: m.producer }] })]);
      const seen = async (u: string) => (await asUser(u)("select comment from expenses order by number")).rows.map((r) => r.comment);
      expect(await seen(USERS.producer)).toEqual(["mío", "conmigo"]);
      expect(await seen(USERS.backend)).toEqual(["mío", "solo de la empresa", "conmigo"]);
      expect(await seen(USERS.admin)).toEqual(["solo de la empresa", "conmigo"]);
      expect(await seen(USERS.viewer)).toEqual([]);
      // Nadie escribe directo en las tablas, y el teléfono del freelance no se lee de la tabla.
      expect(await errorOf(asUser(USERS.backend), "update expenses set amount = 1")).toMatch(/permission denied/);
      expect(await errorOf(asUser(USERS.backend), "select phone from after_party_members")).toMatch(/permission denied/);
      // Quien registra solo ve su saldo.
      const s = (await asUser(USERS.producer)(SUMMARY, [EVENT])).rows[0].s;
      expect(s.role).toBe("registra");
      expect(s.balances.map((x: { member: string }) => x.member)).toEqual([m.producer]);
      expect(s.total).toBeNull();
    });
  });

  it("nadie borra: se anula con motivo; un aprobado ya no se edita", async () => {
    await scenario(async ({ admin, asUser }) => {
      await open(admin);
      const p = asUser(USERS.producer);
      const id = (await p(ADD, [EVENT, expense({})])).rows[0].id;
      expect(await errorOf(p, "select public.ap_edit_expense($1, $2::jsonb, null)", [id, expense({ amount: 400 })])).toMatch(/por qué/);
      await p("select public.ap_edit_expense($1, $2::jsonb, 'faltaba el peaje')", [id, expense({ amount: 400 })]);
      const h = (await admin("select action, before->>'amount' b, after->>'amount' a, reason from expense_history where expense_id = $1 order by id", [id])).rows;
      expect(h[1]).toMatchObject({ action: "editó", b: "354.00", a: "400.00", reason: "faltaba el peaje" });
      await asUser(USERS.backend)("select public.ap_review_expense($1, true, null)", [id]);
      expect(await errorOf(p, "select public.ap_edit_expense($1, $2::jsonb, 'otra vez')", [id, expense({ amount: 1 })])).toMatch(/ya no se edita/);
      expect(await errorOf(p, "select public.ap_void_expense($1, 'me equivoqué')", [id])).toMatch(/quien aprueba/);
      expect(await errorOf(asUser(USERS.backend), "select public.ap_void_expense($1, 'no')", [id])).toMatch(/motivo/);
      await asUser(USERS.backend)("select public.ap_void_expense($1, 'duplicado del #2')", [id]);
      expect((await admin("select status, void_reason from expenses where id = $1", [id])).rows[0]).toEqual({ status: "anulado", void_reason: "duplicado del #2" });
      expect(await errorOf(admin, "delete from expenses where id = $1", [id])).toMatch(/nada se borra/);
      expect(await errorOf(admin, "update expense_history set reason = 'x'")).toMatch(/nada se borra/);
    });
  });
});

describe("Cuentas claras e informe al cliente", () => {
  it("reduce a pocos pagos (el cliente le paga a la empresa), se cierra en cero y el cliente recibe solo lo suyo", async () => {
    await scenario(async ({ admin, asUser, anon }) => {
      await open(admin);
      const m = await members(admin);
      const b = asUser(USERS.backend);
      const p = asUser(USERS.producer);
      // El productor pagó S/ 600 de catering (todo de la empresa); la empresa pagó S/ 1,000 de pantalla, 40% del cliente.
      const cat = (await p(ADD, [EVENT, expense({ amount: 600, category: "Alimentos e hidratación", provider_id: PROVIDER })])).rows[0].id;
      await b("select public.ap_review_expense($1, true, null)", [cat]);
      await b(ADD, [EVENT, expense({ amount: 1000, category: "Pantallas y video", paid_by: m.empresa, comment: "Pantalla extra", split_method: "porcentaje", shares: [{ member: m.empresa, value: 60 }, { member: m.cliente, value: 40 }] })]);
      const s = (await b(SUMMARY, [EVENT])).rows[0].s;
      const sugg = s.suggestions.map((x: { from: string; to: string; amount: number }) => [x.from, x.to, Number(x.amount)]);
      expect(sugg).toEqual([
        [m.cliente, m.empresa, 400],
        [m.empresa, m.producer, 600],
      ]);
      expect(s.lights.saldos_en_cero).toBe(false);
      expect(await errorOf(b, "select public.ap_send_report($1)", [EVENT])).toMatch(/saldos pendientes/);
      // Pagos hechos por fuera, con constancia.
      expect(await errorOf(p, "select public.ap_record_payment($1, 'pago', $2, $3, 600, 'Transferencia', null, null, null)", [EVENT, m.empresa, m.producer])).toMatch(/quien paga o aprueba/);
      expect(await errorOf(b, "select public.ap_record_payment($1, 'pago', $2, $3, 600, 'Transferencia', null, null, null)", [EVENT, m.empresa, m.producer])).toMatch(/constancia/);
      const pay = (await b("select public.ap_record_payment($1, 'pago', $2, $3, 600, 'Transferencia', $4, null, null) id", [EVENT, m.empresa, m.producer, receipt("constancia")])).rows[0].id;
      await p("select public.ap_confirm_payment($1)", [pay]);
      await b("select public.ap_record_payment($1, 'pago', $2, $3, 400, 'Transferencia', $4, null, null)", [EVENT, m.cliente, m.empresa, receipt("reembolso")]);
      expect(await errorOf(b, "select public.ap_send_report($1)", [EVENT])).toMatch(/retro/);
      for (const q of [1, 2, 3]) await b("select public.ap_answer_retro($1, $2, 'Respuesta', null, null)", [EVENT, q]);
      // Proveedores: saldo y estrellas.
      await b("select public.ap_set_commitment($1, $2, '8 líneas', 900, 'parcial', null)", [EVENT, PROVIDER]);
      await p("select public.ap_rate_provider($1, $2, 4, 'Llegaron tarde', 'con_reparos')", [EVENT, PROVIDER]);
      const prov = (await b("select public.ap_providers($1) v", [EVENT])).rows[0].v[0];
      expect(prov).toMatchObject({ paid: 600, agreed: 900, delivered: "parcial", avg_stars: 4 });
      expect((await p("select public.ap_providers($1) v", [EVENT])).rows[0].v[0].paid).toBeNull();
      // Presupuesto contra real por rubro.
      await admin("insert into event_budget_lines (event_id, title, quantity, unit_cost, category) values ($1, 'Catering', 1, 500, 'Alimentos e hidratación')", [EVENT]);
      const bvr = (await b("select public.ap_budget_vs_real($1) v", [EVENT])).rows[0].v;
      expect(bvr.rows.find((r: { category: string }) => r.category === "Alimentos e hidratación")).toMatchObject({ planned: 500, real: 600 });
      expect(await errorOf(p, "select public.ap_budget_vs_real($1)", [EVENT])).toMatch(/aprueba o paga/);
      // Enviar y cerrar.
      await b("select public.ap_send_report($1)", [EVENT]);
      expect((await admin("select status from after_parties")).rows[0].status).toBe("cerrado");
      expect(await errorOf(p, ADD, [EVENT, expense({})])).toMatch(/ya se cerró/);
      const report = (await asUser(USERS.viewer)("select public.ap_client_report($1) r", [EVENT])).rows[0].r;
      expect(Number(report.reimbursable_total)).toBe(400);
      expect(report.reimbursables).toHaveLength(1);
      expect(JSON.stringify(report)).not.toMatch(/Alimentos|balances|suggestions/);
      expect((await admin("select count(*)::int n from client_notices where event_id = $1 and body like 'Tu informe de cierre%'", [EVENT])).rows[0].n).toBe(1);
      // El cliente abre el comprobante de su reembolsable, no otros.
      expect((await asUser(USERS.viewer)("select public.can_read_ap_file($1) ok", [report.reimbursables[0].receipt])).rows[0].ok).toBe(true);
      expect((await asUser(USERS.viewer)("select public.can_read_ap_file($1) ok", [receipt("constancia")])).rows[0].ok).toBe(false);
      expect(await errorOf(anon, "select count(*) from closing_reports")).toMatch(/permission denied/);
    });
  });

  it("adelantos «por rendir» y el enlace privado del freelance", async () => {
    await scenario(async ({ admin, asUser, anon }) => {
      await open(admin);
      const m = await members(admin);
      const b = asUser(USERS.backend);
      const carla = (await b("select public.ap_add_member($1, null, 'Carla Soto', '+51 999 111 222', 'registra') id", [EVENT])).rows[0].id;
      await b("select public.ap_record_payment($1, 'adelanto', $2, $3, 500, 'Efectivo', null, null, 'Recibió en mano')", [EVENT, m.empresa, carla]);
      expect(await errorOf(asUser(USERS.producer), "select public.ap_record_payment($1, 'adelanto', $2, $3, 100, 'Efectivo', null, null, 'x')", [EVENT, m.empresa, m.producer])).toMatch(/adelanto/);
      // Carla gastó S/ 470 (lo registra quien aprueba a su nombre): debe devolver S/ 30.
      await b(ADD, [EVENT, expense({ amount: 470, paid_by: carla })]);
      const token = (await b(SUMMARY, [EVENT])).rows[0].s.members.find((x: { id: string }) => x.id === carla).token;
      expect(token).toBeTruthy();
      expect((await asUser(USERS.producer)(SUMMARY, [EVENT])).rows[0].s.members.find((x: { id: string }) => x.id === carla).token).toBeNull();
      const view = (await anon("select public.ap_member_view($1) v", [token])).rows[0].v;
      expect(Number(view.balance)).toBe(-30);
      expect(view.suggestions).toEqual([expect.objectContaining({ from: carla, to: m.empresa, amount: 30 })]);
      expect((await anon("select public.ap_member_view(gen_random_uuid()) v")).rows[0].v).toBeNull();
    });
  });

  it("si vence el plazo: alerta roja interna y todo gasto nuevo pide aprobación", async () => {
    await scenario(async ({ admin, asUser }) => {
      await open(admin);
      await admin("update after_parties set deadline_at = now() - interval '1 hour'");
      const id = (await asUser(USERS.producer)(ADD, [EVENT, expense({ amount: 20, doc_type: "boleta" })])).rows[0].id;
      expect((await admin("select status from expenses where id = $1", [id])).rows[0].status).toBe("por_aprobar");
      const alert = (await admin("select level, visible_to_viewer from alerts where rule_key = 'after_party_deadline'")).rows;
      expect(alert).toEqual([{ level: 4, visible_to_viewer: false }]);
      await asUser(USERS.backend)(SUMMARY, [EVENT]);
      expect((await admin("select count(*)::int n from alerts where rule_key = 'after_party_deadline'")).rows[0].n).toBe(1);
    });
  });
});
