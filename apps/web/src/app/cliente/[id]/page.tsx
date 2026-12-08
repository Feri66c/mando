import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import "@/components/cliente/cliente.css";
import { Vitrina } from "@/components/cliente/vitrina";
import { getBrands, getClientView, getEventContext, getEventLook } from "@/lib/data";
import { getClientReport } from "@/lib/after-party";

export const metadata: Metadata = { title: "Tu evento" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Mando Cliente (decisión 147): la vitrina en vivo que el productor general entrega al cliente.
 * La abren el cliente y el productor general («Ver como cliente»). El productor no la ve.
 */
export default async function ClientePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const ctx = await getEventContext(id);
  if (!ctx) notFound();
  const { event } = ctx;
  if (event.role === "producer") notFound(); // el productor no sabe lo que ve el cliente
  if (event.role === "viewer") {
    if (event.archivedAt) notFound();
    if (!event.welcomedAt) redirect(`/bienvenida/${id}`);
    if (event.blockedAt) {
      return (
        <div className="grid min-h-dvh place-items-center px-6 text-center">
          <div className="max-w-md">
            <h1 className="text-3xl font-semibold">{event.name}</h1>
            <p className="mt-3 text-lg text-ink-muted">La producción está actualizando tu evento. Vuelve en unos minutos.</p>
          </div>
        </div>
      );
    }
  }

  const [view, brands, look, report] = await Promise.all([getClientView(id), getBrands(id).catch(() => []), getEventLook(id), getClientReport(id)]);
  if (!view) {
    return (
      <div className="grid min-h-dvh place-items-center px-6 text-center">
        <div className="max-w-md">
          <h1 className="text-2xl font-semibold">{event.name}</h1>
          <p className="mt-3 text-ink-muted">
            {event.role === "backend"
              ? "Falta instalar la pieza 46 (Mando Cliente) en la base para ver esta pantalla."
              : "Tu mando se está preparando. Vuelve en unos minutos."}
          </p>
          <Link href={event.role === "backend" ? `/panel/${id}` : "/eventos"} className="mt-6 inline-flex min-h-12 items-center rounded-full bg-gold-500 px-5 text-navy-950">
            Volver
          </Link>
        </div>
      </div>
    );
  }

  return (
    <>
      {report && (
        // Decisión 151: al cerrar el After Party, el cliente recibe su informe de cierre aquí.
        <Link href={`/cliente/${id}/informe`} className="block bg-gold-500 px-5 py-3 text-center font-semibold text-black">
          Tu informe de cierre está listo · ver PDF y CSV →
        </Link>
      )}
      <Vitrina id={id} view={view} brands={brands} accent={look.accent.color} coverUrl={look.coverUrl} />
    </>
  );
}
