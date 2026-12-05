import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LogList } from "@/components/operacion/blocks";
import { PageTitle } from "@/components/operacion/ui";
import { ParaElCliente } from "@/components/cliente/backend";
import { getClientPicks, getEventContext, getLog } from "@/lib/data";

export const metadata: Metadata = { title: "Bitácora" };

export default async function LogPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getEventContext(id);
  if (!ctx) notFound();
  const isBackend = ctx.event.role === "backend";
  const [log, picks] = await Promise.all([getLog(id, 300), isBackend ? getClientPicks(id) : Promise.resolve(null)]);
  return (
    <>
      <PageTitle>Bitácora</PageTitle>
      <p className="mb-4 mt-1 text-sm text-ink-muted">
        Se actualiza en vivo. Ninguna entrada se edita ni se borra: si algo estuvo mal, se registra una corrección.
      </p>
      {isBackend && (
        <p className="mb-3 text-sm text-ink-muted">
          «Para el cliente» elige qué entradas ve tu cliente en su Mando Cliente. El productor no ve esta marca.
        </p>
      )}
      <LogList
        entries={log}
        timeZone={ctx.event.timezone}
        config={ctx.criticality}
        extra={
          picks
            ? (e) => <ParaElCliente eventId={id} kind="log" refId={String(e.id)} shown={picks.get(`log:${e.id}`)?.shown ?? e.visibleToViewer} />
            : undefined
        }
      />
    </>
  );
}
