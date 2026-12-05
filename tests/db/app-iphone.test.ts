// App de iPhone (decisión 150): eliminar mi cuenta y reportar contenido. Se corre con `npm run test:db`.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";

const USERS = {
  producer: "00000000-0000-0000-0000-0000000000a1",
  backend: "00000000-0000-0000-0000-0000000000a2",
  viewer: "00000000-0000-0000-0000-0000000000a3",
} as const;
const EVENT = "00000000-0000-0000-0000-0000000000e1";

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

describe("Eliminar mi cuenta", () => {
  it("deja el perfil anónimo, quita equipos y avisos, y bloquea el ingreso; la bitácora sigue", async () => {
    await scenario(async ({ admin, asUser }) => {
      await asUser(USERS.producer)("select public.register_push_token('ExponentPushToken[abc123]', 'ios')");
      await admin("insert into auth.sessions (user_id) values ($1)", [USERS.producer]);
      const logsBefore = (await admin("select count(*)::int as n from log_entries")).rows[0].n;

      await asUser(USERS.producer)("select public.delete_my_account()");

      const profile = (await admin("select full_name, deleted_at from profiles where id = $1", [USERS.producer])).rows[0];
      expect(profile.full_name).toBe("Cuenta eliminada");
      expect(profile.deleted_at).not.toBeNull();
      const user = (await admin("select email, banned_until from auth.users where id = $1", [USERS.producer])).rows[0];
      expect(user.email).toMatch(/^eliminada-.*@cuentas\.mando\.invalid$/);
      expect(new Date(user.banned_until).getFullYear()).toBe(2999);
      expect((await admin("select count(*)::int as n from push_tokens where profile_id = $1", [USERS.producer])).rows[0].n).toBe(0);
      expect((await admin("select count(*)::int as n from event_members where profile_id = $1", [USERS.producer])).rows[0].n).toBe(0);
      expect((await admin("select count(*)::int as n from organization_members where profile_id = $1", [USERS.producer])).rows[0].n).toBe(0);
      expect((await admin("select count(*)::int as n from auth.sessions where user_id = $1", [USERS.producer])).rows[0].n).toBe(0);
      expect((await admin("select count(*)::int as n from auth.identities where user_id = $1", [USERS.producer])).rows[0].n).toBe(0);
      expect((await admin("select count(*)::int as n from log_entries")).rows[0].n).toBe(logsBefore);
    });
  });

  it("el único backend de una productora con gente primero nombra a otro", async () => {
    await scenario(async ({ asUser }) => {
      expect(await errorOf(asUser(USERS.backend), "select public.delete_my_account()")).toMatch(/único backend/);
    });
  });

  it("sin sesión no se puede", async () => {
    await scenario(async ({ admin }) => {
      await admin("set local role anon");
      expect(await errorOf(admin, "select public.delete_my_account()")).toMatch(/permission denied|Inicia sesión/);
    });
  });
});

describe("Reportar contenido", () => {
  it("el equipo reporta una entrada y nace una alerta que el cliente no ve", async () => {
    await scenario(async ({ admin, asUser }) => {
      const log = (await admin("select id from log_entries where event_id = $1 limit 1", [EVENT])).rows[0].id;
      const id = (await asUser(USERS.producer)("select public.report_content($1, 'log', $2, 'Foto con datos personales') as id", [EVENT, String(log)])).rows[0].id;
      const alert = (await admin("select rule_key, level, visible_to_viewer, detail from alerts where id = $1", [id])).rows[0];
      expect(alert).toMatchObject({ rule_key: "contenido_reportado", level: 2, visible_to_viewer: false });
      expect(alert.detail).toMatch(/datos personales/);
      expect((await asUser(USERS.viewer)("select count(*)::int as n from alerts where id = $1", [id])).rows[0].n).toBe(0);
    });
  });

  it("quien no es del equipo no reporta", async () => {
    await scenario(async ({ admin, asUser }) => {
      const log = (await admin("select id from log_entries where event_id = $1 limit 1", [EVENT])).rows[0].id;
      expect(await errorOf(asUser(USERS.viewer), "select public.report_content($1, 'log', $2, null)", [EVENT, String(log)])).not.toBeNull();
    });
  });
});

describe("Cuenta demo del revisor de Apple", () => {
  it("crea al revisor con un evento de hoy que puede operar, y se puede correr dos veces", async () => {
    const { readFileSync } = await import("node:fs");
    const script = readFileSync(new URL("../../supabase/cuenta-revisor-apple.sql", import.meta.url), "utf8");
    await scenario(async ({ admin, asUser }) => {
      await admin(script);
      await admin(script);
      const reviewer = "00000000-0000-0000-0000-00000000d0a1";
      const pass = (await admin("select public._demo_reviewer_setup() as p")).rows[0].p as string;
      expect(pass).toMatch(/^Mando-[0-9a-f]{10}$/);
      const ok = (await admin("select encrypted_password = extensions.crypt($1, encrypted_password) as ok from auth.users where email = 'revisor@mando.pe'", [pass])).rows[0].ok;
      expect(ok).toBe(true);
      const items = (await asUser(reviewer)("select id, status from route_items where event_id = '00000000-0000-0000-0000-00000000d0e1' order by sort_order")).rows;
      expect(items).toHaveLength(8);
      expect(items.filter((i) => i.status === "done")).toHaveLength(2);
      await asUser(reviewer)("select public.mark_item($1, 'start')", [items[2].id]);
      expect((await admin("select status from route_items where id = $1", [items[2].id])).rows[0].status).toBe("in_progress");
      const day = (await admin("select (starts_at at time zone 'America/Lima')::date = (now() at time zone 'America/Lima')::date as today from events where id = '00000000-0000-0000-0000-00000000d0e1'")).rows[0].today;
      expect(day).toBe(true);
    });
  });
});
