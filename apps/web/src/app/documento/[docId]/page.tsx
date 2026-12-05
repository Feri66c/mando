import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getEventContext } from "@/lib/data";
import { getDocEvent, getDocument, getTemplates } from "@/lib/documentos";
import { DocSheet, type SheetSignature } from "@/components/documentos/doc-sheet";
import { DocBar } from "@/components/documentos/doc-bar";
import { builtinByKey, formatDateEs } from "@mando/core/master-docs";
import { formatTime, zonedDate, zoneLabel } from "@mando/core/time";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateMetadata({ params }: { params: Promise<{ docId: string }> }): Promise<Metadata> {
  const { docId } = await params;
  const doc = UUID.test(docId) ? await getDocument(docId).catch(() => null) : null;
  // El nombre del PDF sale del título de la página.
  return { title: doc ? `${doc.number} ${doc.templateTitle}` : "Documento" };
}

function stamp(iso: string, tz: string) {
  return `${formatDateEs(zonedDate(iso, tz))}, ${formatTime(iso, tz)} (${zoneLabel(tz)})`;
}

/** Un documento generado (decisión 146): hoja para PDF, papel, JPG por WhatsApp o Word, con sus firmas. */
export default async function DocumentPage({ params }: { params: Promise<{ docId: string }> }) {
  const { docId } = await params;
  if (!UUID.test(docId)) notFound();
  const doc = await getDocument(docId);
  if (!doc) notFound();
  const [ctx, event] = await Promise.all([getEventContext(doc.eventId), getDocEvent(doc.eventId)]);
  if (!ctx || !ctx.isTeam || !event) notFound();
  const { templates } = await getTemplates(event.orgId, true);
  const t = templates.find((x) => x.key === doc.templateKey) ?? builtinByKey(doc.templateKey);
  const tz = event.timezone;

  const signatures: Record<string, SheetSignature> = {};
  for (const [role, s] of Object.entries(doc.signatures)) signatures[role] = { name: s.name, image: s.image, signedAt: s.signed_at ? stamp(s.signed_at, tz) : null };
  const nameFor = (role: string) => doc.data[`${role}_nombre`] ?? "";
  const pending =
    doc.status === "vigente"
      ? doc.signers.filter((s) => !doc.signatures[s.role]).map((s) => ({ role: s.role, label: s.label, name: nameFor(s.role) }))
      : [];
  const created = stamp(doc.createdAt, tz);

  return (
    <div className="hoja-fondo">
      <DocBar
        backHref={`/eventos/${doc.eventId}/documentos?cajon=generados`}
        wordHref={`/documento/${doc.id}/word`}
        fileBase={`${doc.number} ${doc.templateTitle}`.replace(/[\\/:*?"<>|]+/g, " ")}
        shareText={`${doc.number} · ${doc.templateTitle} · ${event.name}`}
        pending={pending}
        docId={doc.id}
        canAnnul={doc.status === "vigente" && (ctx.event.role === "backend" || doc.createdBy === ctx.user.id)}
      />
      <DocSheet
        orgName={event.orgName}
        orgLogoUrl={event.orgLogoUrl}
        title={doc.templateTitle}
        number={doc.number}
        eventName={event.name}
        serviceCode={event.serviceCode}
        dateLabel={created}
        body={doc.body}
        items={doc.items}
        showItems={Boolean(t?.items) || doc.items.length > 0}
        signers={doc.signers}
        signatures={signatures}
        signerNames={Object.fromEntries(doc.signers.map((s) => [s.role, nameFor(s.role)]))}
        footer={`Generado en MANDO el ${created}${doc.createdByName ? ` por ${doc.createdByName}` : ""}. Hora del servidor. Huella sha256 ${doc.sha256}: cualquier cambio al texto la rompe. Queda registrado en la bitácora del evento.`}
        annulled={doc.status === "anulado" ? { reason: doc.annulReason ?? "", at: doc.annulledAt ? stamp(doc.annulledAt, tz) : "" } : null}
      />
    </div>
  );
}
