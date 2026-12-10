import { notFound } from "next/navigation";
import { getEventContext } from "@/lib/data";
import { getApSummary } from "@/lib/after-party";
import { Empty, PageTitle } from "@/components/operacion/ui";
import { ApTabs } from "@/components/after-party/ui";
import { OpenAfterParty } from "@/components/after-party/forms";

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
          {s.open ? (
            <Empty>Este After Party es privado y no estás invitado. Pídele al productor general que te sume.</Empty>
          ) : !closed ? (
            <Empty>El After Party se abre solo cuando el evento termina: ahí se cierran las cuentas del equipo.</Empty>
          ) : !s.enabled ? (
            <Empty>After Party es un PLUS de MANDO. El productor general lo activa en Panel → After Party.</Empty>
          ) : backend ? (
            <div className="rounded-card bg-surface-100 p-4">
              <p>El evento ya cerró. Abre el After Party para cerrar las cuentas del equipo.</p>
              <OpenAfterParty eventId={id} />
            </div>
          ) : (
            <Empty>El productor general aún no abre el After Party de este evento.</Empty>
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
      <ApTabs eventId={id} role={s.role} />
      <div className="mt-4">{children}</div>
    </div>
  );
}
