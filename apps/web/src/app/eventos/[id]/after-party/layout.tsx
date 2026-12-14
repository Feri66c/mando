import { notFound } from "next/navigation";
import { getEventContext } from "@/lib/data";
import { getApSummary, getPartyView, isFiestaInstalled } from "@/lib/after-party";
import { Empty, PageTitle } from "@/components/operacion/ui";
import { ApTabs } from "@/components/after-party/ui";
import { OpenAfterParty } from "@/components/after-party/forms";
import { OpenParty } from "@/components/after-party/party-forms";

/** After Party (decisión 151): privado. Solo entra quien está invitado; el cliente nunca. */
export default async function AfterPartyLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getEventContext(id);
  if (!ctx || !ctx.isTeam) notFound();
  const s = await getApSummary(id);
  if (!s.open || !s.role) {
    const closed = ctx.event.status === "closed";
    const backend = ctx.event.role === "backend";
    return (
      <>
        <PageTitle>After Party</PageTitle>
        <div className="mt-4">
          {!backend ? (
            // Quien no está invitado no sabe si hay fiesta: el mismo texto en todos los casos.
            <Empty>El After Party es privado. Aparece aquí cuando te invitan.</Empty>
          ) : s.open ? (
            <Empty>Este After Party es privado y no estás en la lista.</Empty>
          ) : !s.enabled ? (
            <Empty>After Party es un PLUS de MANDO. El productor general lo activa en Panel → After Party.</Empty>
          ) : !(await isFiestaInstalled()) ? (
            // Sin la pieza 50 todo sigue como antes: el cierre de cuentas, al cerrar el evento.
            closed ? <OpenAfterParty eventId={id} /> : <Empty>El After Party se abre cuando el evento se cierra.</Empty>
          ) : (
            <>
              <div className="rounded-card bg-surface-100 p-4">
                <p className="font-display text-lg font-semibold">La reunión privada del equipo</p>
                <p className="mt-1 text-sm text-ink-muted">Ábrela cuando quieras: eliges quién va, cada uno dice qué lleva y al final las cuentas quedan claras entre todos.</p>
                <OpenParty eventId={id} timezone={ctx.event.timezone} />
              </div>
              {closed && (
                <div className="mt-3 rounded-card bg-surface-100 p-4">
                  <p className="text-sm text-ink-muted">¿Prefieres el cierre de cuentas del evento, con comprobantes e informe al cliente?</p>
                  <OpenAfterParty eventId={id} />
                </div>
              )}
            </>
          )}
        </div>
      </>
    );
  }
  return (
    <div className="informe">
      <div className="no-imprimir flex items-center justify-between gap-2">
        <p className="font-display text-sm font-bold uppercase tracking-[0.14em] text-gold-300">After Party</p>
        <span className="border border-gold-500 px-2 py-0.5 text-xs font-bold text-gold-300">{s.status === "cerrado" ? "CERRADO" : "PRIVADO"}</span>
      </div>
      {!(await getPartyView(id)) && <ApTabs eventId={id} role={s.role} />}
      <div className="mt-4">{children}</div>
    </div>
  );
}
