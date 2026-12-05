import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Creditos } from "@/components/operacion/creditos";
import { tonoDeArea } from "@/components/operacion/equipo";
import { Empty, PageTitle } from "@/components/operacion/ui";
import { seesAll } from "@mando/core/command";
import { creditCount, creditSections, creditsText, rollSeconds } from "@mando/core/credits";
import { formatEventRange } from "@mando/core/time";
import { getBrands, getCommandChain, getEventContext } from "@/lib/data";

export const metadata: Metadata = { title: "Créditos" };

/**
 * Créditos del evento (decisión 143): cada persona por jerarquía y área, como el final de una película.
 * Se pueden ver en cualquier momento; al cierre aparecen en «Estrellas y cierre». Salen de la cadena de mando
 * que la base ya filtró: un submando ve los créditos de su línea, nunca más de lo que su visibilidad deja.
 */
export default async function CreditsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getEventContext(id);
  if (!ctx || !ctx.isTeam) notFound();
  const { event } = ctx;
  const [chain, brands] = await Promise.all([getCommandChain(id).catch(() => []), getBrands(id)]);
  const sections = creditSections(chain);
  const when = formatEventRange(event.startsAt, event.endsAt, event.timezone).split(" · ")[0] ?? "";
  const tonos: Record<string, string> = {};
  for (const s of sections) {
    const t = s.area ? tonoDeArea(s.area) : undefined;
    if (t) tonos[s.key] = t;
  }
  const full = seesAll(event.role, event.visibility);

  return (
    <>
      <PageTitle>Créditos</PageTitle>
      <p className="mb-4 mt-1 text-base text-ink-muted">
        {event.status === "closed" ? "El evento cerró. Este es el equipo que lo hizo posible." : "El equipo de este evento, por jerarquía y área. Al cierre quedan como los créditos finales."}
        {!full && " Ves los créditos de tu línea de mando."}
      </p>
      {creditCount(sections) === 0 ? (
        <Empty>Todavía no hay nadie en la cadena de mando de este evento.</Empty>
      ) : (
        <Creditos
          eventName={event.name}
          when={when}
          venue={event.venueName}
          sections={sections}
          brands={brands.map((b) => ({ id: b.id, name: b.name, logoUrl: b.logoUrl }))}
          tonos={tonos}
          seconds={rollSeconds(sections)}
          shareText={creditsText(event.name, when, sections, brands.map((b) => b.name))}
        />
      )}
      <p className="no-imprimir mt-5 text-center">
        <Link href={`/eventos/${id}/equipo`} className="text-base text-ice-300 underline underline-offset-4">
          Ver el organigrama del equipo
        </Link>
      </p>
    </>
  );
}
