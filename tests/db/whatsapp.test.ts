// WhatsApp (pieza 50, decisión 158): la clave vive solo en la base, el código de ingreso sale con el hook de Supabase
// y las invitaciones pueden salir por WhatsApp. Cada prueba corre en una transacción que se deshace al final.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";

const EVENT = "00000000-0000-0000-0000-0000000000e1";
const USERS = {
  producer: "00000000-0000-0000-0000-0000000000a1", // no administra la productora
  backend: "00000000-0000-0000-0000-0000000000a2", // administra la productora
  client: "00000000-0000-0000-0000-0000000000a3",
} as const;
const PHONE_ID = "123456789012345";
const TOKEN = "EAAG" + "x".repeat(120);
const SET = "select public.set_whatsapp_config($1, $2)";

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


describe("WhatsApp", () => {
  it("normaliza números de Perú y rechaza lo que no es un número", async () => {
    await scenario(async ({ admin }) => {
      const r = await admin(
        "select public._whatsapp_phone('987 654 321') a, public._whatsapp_phone('+51 987-654-321') b, public._whatsapp_phone('0051987654321') c, public._whatsapp_phone('hola') d",
      );
      expect(r.rows[0]).toEqual({ a: "+51987654321", b: "+51987654321", c: "+51987654321", d: null });
    });
  });

  it("solo un backend conecta WhatsApp, la clave nunca sale, y después solo quien la conectó la cambia", async () => {
    await scenario(async ({ admin, asUser, anon }) => {
      expect(await errorOf(asUser(USERS.producer), SET, [PHONE_ID, TOKEN])).toMatch(/Solo el backend/);
      expect(await errorOf(anon, SET, [PHONE_ID, TOKEN])).not.toBeNull();
      expect(await errorOf(asUser(USERS.backend), SET, ["abc", TOKEN])).toMatch(/solo números/);
      expect(await errorOf(asUser(USERS.backend), SET, [PHONE_ID, "corta"])).toMatch(/no parece completa/);
      expect(await errorOf(asUser(USERS.backend), SET, [PHONE_ID, TOKEN])).toBeNull();

      const status = (await asUser(USERS.backend)("select public.whatsapp_status() s")).rows[0].s;
      expect(status.connected).toBe(true);
      expect(status.phone_id_tail).toBe("2345");
      expect(status.can_manage).toBe(true);
      expect(JSON.stringify(status)).not.toContain(TOKEN);
      expect(await errorOf(asUser(USERS.producer), "select public.whatsapp_status()")).toMatch(/Solo un backend/);
      expect(await errorOf(asUser(USERS.backend), "select value from app_settings")).not.toBeNull();
      expect((await anon("select public.whatsapp_ready() r")).rows[0].r).toBe(true);

      // Otro backend de otra productora no puede pisar la clave.
      const other = "00000000-0000-4000-8000-000000000950";
      await admin("insert into auth.users (id, email) values ($1, 'otro@mando.test')", [other]);
      await admin("insert into organization_members (organization_id, profile_id, is_admin) values ('00000000-0000-0000-0000-000000009904', $1, true)", [other]);
      expect(await errorOf(asUser(other), SET, [PHONE_ID, TOKEN])).toMatch(/Solo el backend/);
      expect(await errorOf(asUser(other), "select public.disconnect_whatsapp()")).toMatch(/Solo el backend/);

      // Sin clave nueva se cambia solo el número; la clave guardada queda igual.
      expect(await errorOf(asUser(USERS.backend), SET, ["999999999", ""])).toBeNull();
      expect((await admin("select value from app_settings where key = 'whatsapp_token'")).rows[0].value).toBe(TOKEN);

      await asUser(USERS.backend)("select public.disconnect_whatsapp()");
      expect((await anon("select public.whatsapp_ready() r")).rows[0].r).toBe(false);
    });
  });

  it("el hook de Supabase falla claro sin WhatsApp y registra el envío cuando está conectado", async () => {
    await scenario(async ({ admin, asUser }) => {
      const event = { user: { id: USERS.producer, phone: "51987654321" }, sms: { otp: "123456" } };
      const off = (await admin("select public.mando_whatsapp_code_hook($1::jsonb) r", [JSON.stringify(event)])).rows[0].r;
      expect(off.error.message).toMatch(/no está conectado/);
      const bad = (await admin("select public.mando_whatsapp_code_hook($1::jsonb) r", [JSON.stringify({ user: {}, sms: {} })])).rows[0].r;
      expect(bad.error.http_code).toBe(400);

      await asUser(USERS.backend)(SET, [PHONE_ID, TOKEN]);
      const on = (await admin("select public.mando_whatsapp_code_hook($1::jsonb) r", [JSON.stringify(event)])).rows[0].r;
      expect(on).toEqual({});
      const log = (await admin("select kind, phone_tail, note from whatsapp_log order by id desc limit 1")).rows[0];
      expect(log).toEqual({ kind: "codigo", phone_tail: "4321", note: "sin_pg_net" });
      // Nadie con sesión puede llamar al hook ni al envío directo.
      expect(await errorOf(asUser(USERS.backend), "select public.mando_whatsapp_code_hook('{}'::jsonb)")).not.toBeNull();
      expect(await errorOf(asUser(USERS.backend), "select public._whatsapp_send('prueba', '51987654321', 'x', '[]'::jsonb)")).not.toBeNull();
    });
  });

  it("la invitación por WhatsApp: solo el backend del evento, guarda el número y queda para «Mi perfil»", async () => {
    await scenario(async ({ admin, asUser }) => {
      const inv = (
        await admin(
          "insert into invitations (event_id, email, full_name, role, title, level, invited_by) values ($1, 'nueva@mando.test', 'Ana Nueva', 'producer', 'Jefa de piso', 3, $2) returning id",
          [EVENT, USERS.backend],
        )
      ).rows[0].id;
      const SEND = "select public.send_whatsapp_invitation($1, $2, 'Fer', 'https://mando.example/ingresar') r";
      expect(await errorOf(asUser(USERS.producer), SEND, [inv, "987654321"])).toMatch(/permiso/);
      expect(await errorOf(asUser(USERS.backend), SEND, [inv, "12"])).toMatch(/WhatsApp válido/);
      // Sin WhatsApp conectado guarda el número y avisa que no salió.
      expect((await asUser(USERS.backend)(SEND, [inv, "987 654 321"])).rows[0].r).toBe(false);
      expect((await admin("select phone from invitations where id = $1", [inv])).rows[0].phone).toBe("+51987654321");
      await asUser(USERS.backend)(SET, [PHONE_ID, TOKEN]);
      expect((await asUser(USERS.backend)(SEND, [inv, "987654321"])).rows[0].r).toBe(false); // sin pg_net en pruebas
      expect((await admin("select count(*)::int n from whatsapp_log where kind = 'invitacion'")).rows[0].n).toBe(1);

      await admin("update invitations set accepted_at = now(), accepted_by = $2 where id = $1", [inv, USERS.client]);
      expect((await asUser(USERS.client)("select public.my_invited_phone() p")).rows[0].p).toBe("+51987654321");
      expect(await errorOf(asUser(USERS.backend), SEND, [inv, "987654321"])).toMatch(/ya no está pendiente/);
    });
  });

  it("el chequeo de piezas suma la 50", async () => {
    await scenario(async ({ asUser }) => {
      const r = await asUser(USERS.backend)("select installed from public.mando_check() where piece = 50");
      expect(r.rows[0].installed).toBe(true);
    });
  });
});
