import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Eyebrow, PanelShell } from "@/components/panel/kit";
import { Card } from "@/components/operacion/ui";
import { WhatsappConfigForm, WhatsappDisconnect } from "@/components/panel/whatsapp";
import { getWhatsappStatus } from "@/app/actions/whatsapp";
import { getAdminOrgs, getCurrentUser, getMyLook, getMyOrgBrand } from "@/lib/data";

export const metadata: Metadata = { title: "WhatsApp" };
export const dynamic = "force-dynamic";

const KIND: Record<string, string> = { codigo: "Código de ingreso", invitacion: "Invitación", prueba: "Prueba" };

function result(r: { note: string | null; status_code: number | null; error: string | null }): string {
  if (r.note === "sin_conectar") return "No salió: WhatsApp no estaba conectado";
  if (r.note === "sin_pg_net") return "No salió: falta pg_net en la base";
  if (r.status_code == null) return "Enviando…";
  if (r.status_code >= 200 && r.status_code < 300) return "Entregado a WhatsApp";
  return `Meta lo rechazó (${r.status_code})${r.error ? `: ${r.error}` : ""}`;
}

/** WhatsApp de MANDO (decisión 158): conectar una vez, ver si los mensajes salen. Solo backend. */
export default async function WhatsappPage() {
  const user = await getCurrentUser();
  const orgs = await getAdminOrgs(user.id);
  if (orgs.length === 0) redirect("/eventos");
  const [brand, look, { status, error }] = await Promise.all([getMyOrgBrand(user.id), getMyLook(user.id), getWhatsappStatus()]);

  return (
    <PanelShell userName={user.fullName} brand={brand} face={look.faceUrl}>
      <Link href="/panel" className="inline-flex min-h-11 items-center text-sm font-medium text-ice-300 underline underline-offset-4">
        ← Panel
      </Link>
      <Eyebrow className="mt-4">Servicios externos</Eyebrow>
      <h1 className="mt-1 font-display text-[32px] font-bold leading-none">WhatsApp</h1>
      <p className="mt-2 max-w-2xl text-base text-ink-muted">
        Con WhatsApp conectado, el código de 6 dígitos para entrar a MANDO llega por WhatsApp a quien activó su número en «Mi perfil», y las
        invitaciones salen también por WhatsApp cuando escribes el número de la persona.
      </p>

      {error && (
        <Card className="mt-6">
          <p role="alert">{error}</p>
        </Card>
      )}

      {status && (
        <>
          <Card className="mt-6">
            <div className="flex flex-wrap items-center gap-3">
              <span className={`inline-block h-3 w-3 rounded-full ${status.connected ? "bg-ok" : "bg-critical"}`} aria-hidden />
              <p className="font-display text-xl font-bold">
                {status.connected ? `Conectado · número que termina en ${status.phone_id_tail}` : "Sin conectar"}
              </p>
            </div>
            {!status.pg_net && <p className="mt-2 text-sm text-critical">La base no tiene pg_net activo: los mensajes no pueden salir.</p>}
            {status.can_manage ? (
              <div className="mt-5 space-y-5">
                <WhatsappConfigForm connected={status.connected} templateCodigo={status.template_codigo} templateInvitacion={status.template_invitacion} />
                {status.connected && <WhatsappDisconnect />}
              </div>
            ) : (
              <p className="mt-3 text-sm text-ink-muted">Lo conectó otro backend de MANDO. Solo esa persona puede cambiarlo.</p>
            )}
          </Card>

          <Card className="mt-6">
            <h2 className="font-display text-lg font-semibold">Últimos envíos</h2>
            {status.recent.length === 0 ? (
              <p className="mt-2 text-sm text-ink-muted">Todavía no salió ningún mensaje.</p>
            ) : (
              <ul className="mt-3 divide-y divide-line">
                {status.recent.map((r, i) => (
                  <li key={i} className="flex flex-wrap items-baseline justify-between gap-2 py-2 text-sm">
                    <span>
                      {KIND[r.kind] ?? r.kind} · ···{r.phone_tail}
                    </span>
                    <span className="text-ink-muted">
                      {new Date(r.at).toLocaleString("es-PE", { timeZone: "America/Lima", dateStyle: "short", timeStyle: "short" })} · {result(r)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="mt-6">
            <h2 className="font-display text-lg font-semibold">Plantillas que pide Meta</h2>
            <p className="mt-1 text-sm text-ink-muted">WhatsApp solo deja escribir primero con plantillas aprobadas. Estas son las dos de MANDO, en español.</p>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <div className="border-l-2 border-gold-500 bg-surface-000 px-4 py-3 text-sm">
                <p className="font-mono text-xs uppercase tracking-wider text-ink-muted">Autenticación · {status.template_codigo}</p>
                <p className="mt-2">
                  «<b>123456</b> es tu código de verificación. Por tu seguridad, no lo compartas.» · Vence en 10 minutos · Botón «Copiar código».
                </p>
              </div>
              <div className="border-l-2 border-gold-500 bg-surface-000 px-4 py-3 text-sm">
                <p className="font-mono text-xs uppercase tracking-wider text-ink-muted">Utilidad · {status.template_invitacion}</p>
                <p className="mt-2 whitespace-pre-line">
                  {"Hola {{1}}, {{2}} te invitó a {{3}} en MANDO como {{4}}.\nEntra aquí con tu correo: {{5}}\nSi no esperabas esta invitación, ignora este mensaje."}
                </p>
              </div>
            </div>
          </Card>
        </>
      )}
    </PanelShell>
  );
}
