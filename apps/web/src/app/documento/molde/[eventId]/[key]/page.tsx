import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getEventContext } from "@/lib/data";
import { getDocEvent, getTemplates } from "@/lib/documentos";
import { DocSheet } from "@/components/documentos/doc-sheet";
import { DocBar } from "@/components/documentos/doc-bar";
import { renderClauses } from "@mando/core/master-docs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const metadata: Metadata = { title: "Molde para imprimir" };

/** Un molde vacío (decisión 146): para imprimir y llenar a mano cuando no hay señal o no hay tiempo. */
export default async function BlankTemplatePage({ params }: { params: Promise<{ eventId: string; key: string }> }) {
  const { eventId, key } = await params;
  if (!UUID.test(eventId)) notFound();
  const [ctx, event] = await Promise.all([getEventContext(eventId), getDocEvent(eventId)]);
  if (!ctx || !ctx.isTeam || !event) notFound();
  const { templates } = await getTemplates(event.orgId);
  const t = templates.find((x) => x.key === key);
  if (!t) notFound();
  const body = renderClauses(t.clauses, {}, { evento: event.name, numero: "", fecha: "" });
  return (
    <div className="hoja-fondo">
      <DocBar
        backHref={`/eventos/${eventId}/documentos`}
        wordHref={`/documento/molde/${eventId}/${t.key}/word`}
        fileBase={`${t.title} (molde)`}
        shareText={`${t.title} · ${event.name}`}
      />
      <DocSheet
        orgName={event.orgName}
        orgLogoUrl={event.orgLogoUrl}
        title={t.title}
        number={`${t.prefix}-____`}
        eventName={event.name}
        serviceCode={event.serviceCode}
        dateLabel="Fecha: ____/____/______"
        body={body}
        items={[]}
        showItems={t.items}
        signers={t.signers}
        signatures={{}}
        signerNames={{}}
        footer="Molde de MANDO para llenar a mano. Al volver la señal, súbelo firmado al «Archivo del evento» (Actas y cargos firmados en papel) o genéralo en MANDO para que reciba su número."
      />
    </div>
  );
}
