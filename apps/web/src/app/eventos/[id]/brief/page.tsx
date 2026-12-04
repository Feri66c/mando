import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BriefText } from "@/components/operacion/brief-text";
import { Card, Empty, PageTitle, SectionTitle, buttonPrimary, buttonSecondary } from "@/components/operacion/ui";
import { getBrief, getBriefDocuments, getEventContext, getExportLogos } from "@/lib/data";
import { BriefExport } from "@/components/operacion/brief-export";
import { referenceNumber } from "@mando/core/event-sheet";
import { BriefActions } from "./acciones";

export const metadata: Metadata = { title: "Brief" };

/**
 * El brief completo del evento para todo el equipo: sinopsis, objetivo, asistentes, el texto entero y sus referencias.
 * El backend lo edita desde aquí (abre su editor del panel); cada cambio crea una versión nueva que el equipo vuelve a leer.
 */
export default async function EventBriefPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getEventContext(id);
  if (!ctx || !ctx.isTeam) notFound();
  const { event, user } = ctx;
  const [brief, documents] = await Promise.all([getBrief(id, user.id), getBriefDocuments(id).catch(() => [])]);
  const isBackend = event.role === "backend";
  const refs = documents
    .map((d) => ({ ...d, n: referenceNumber(d.name) }))
    .sort((a, b) => (a.n ?? 999) - (b.n ?? 999));

  return (
    <>
      <PageTitle aside={brief ? <span className="font-mono text-sm text-ink-muted">Versión {brief.version}</span> : undefined}>Brief</PageTitle>
      <p className="mb-4 mt-1 text-sm text-ink-muted">
        {event.name}. Lo que todo el equipo tiene que saber antes de tomar el mando.
      </p>

      {isBackend && (
        <div className="mb-4 flex flex-wrap gap-2">
          <Link href={`/panel/${id}#brief`} className={`${buttonPrimary} boton-vivo`}>
            Editar el brief
          </Link>
        </div>
      )}
      {isBackend && brief && (
        <div className="mb-4">
          <BriefExport
            eventId={id}
            logos={await getExportLogos(id, user.id)}
            word={{ brief: brief.summary, synopsis: brief.synopsis ?? "", documents: documents.map((d) => d.name) }}
            buttonClassName={buttonSecondary}
          />
        </div>
      )}
      {isBackend && (
        <p className="-mt-2 mb-4 text-xs text-ink-muted">
          Al guardar un cambio nace una versión nueva: queda en la bitácora y el equipo vuelve a confirmar que la leyó.
        </p>
      )}

      {!brief ? (
        <Empty>{isBackend ? "Este evento todavía no tiene brief. Escríbelo con «Editar el brief»." : "Este evento todavía no tiene brief."}</Empty>
      ) : (
        <>
          {brief.synopsis && (
            <div className="brief-puntos">
              <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-ice-300">Sinopsis</p>
              <p className="mt-1 text-lg leading-snug">{brief.synopsis}</p>
            </div>
          )}

          {(brief.objective || brief.attendees) && (
            <dl className="mt-3 grid gap-2 sm:grid-cols-2">
              {brief.objective && (
                <div className="rounded-card bg-surface-100 p-4">
                  <dt className="font-mono text-xs uppercase tracking-[0.16em] text-ink-muted">Objetivo</dt>
                  <dd className="mt-1 whitespace-pre-line">{brief.objective}</dd>
                </div>
              )}
              {brief.attendees && (
                <div className="rounded-card bg-surface-100 p-4">
                  <dt className="font-mono text-xs uppercase tracking-[0.16em] text-ink-muted">Asistentes</dt>
                  <dd className="mt-1">{brief.attendees}</dd>
                </div>
              )}
            </dl>
          )}

          <SectionTitle>El brief completo</SectionTitle>
          <Card>
            <BriefText text={brief.summary} className="hoja-brief brief-completo" />
          </Card>

          {(brief.documentUrl || refs.length > 0) && (
            <>
              <SectionTitle>Documentos y referencias</SectionTitle>
              <ul className="grid gap-2">
                {brief.documentUrl && (
                  <li>
                    <a href={brief.documentUrl} target="_blank" rel="noreferrer" className="block rounded-card bg-surface-100 p-4 underline-offset-4 hover:underline">
                      <span className="font-mono text-xs uppercase tracking-[0.16em] text-ink-muted">Documento del brief</span>
                      <span className="mt-1 block font-semibold">{brief.documentName}</span>
                    </a>
                  </li>
                )}
                {refs.map((d) => (
                  <li key={d.id} className="rounded-card bg-surface-100 p-4">
                    {d.url ? (
                      <a href={d.url} target="_blank" rel="noreferrer" className="font-semibold underline-offset-4 hover:underline">
                        {d.name}
                      </a>
                    ) : (
                      <span className="font-semibold">{d.name}</span>
                    )}
                    {d.note && <p className="mt-1 text-sm text-ink-muted">{d.note}</p>}
                  </li>
                ))}
              </ul>
            </>
          )}

          {!isBackend && (
            <>
              <SectionTitle>¿Lo leíste?</SectionTitle>
              <Card>
                <p className="mb-3 text-sm">
                  {brief.acked ? "Ya confirmaste que leíste esta versión del brief." : "Hay una versión nueva del brief que todavía no confirmaste."}
                </p>
                {brief.doubt && (
                  <div className="mb-3 rounded-card bg-surface-200 p-3 text-sm">
                    <p>
                      <strong>Tu duda:</strong> {brief.doubt.question}
                    </p>
                    <p className="mt-1 text-ink-muted">
                      {brief.doubt.status === "answered" ? `Respuesta del backend: ${brief.doubt.answer ?? "—"}` : "Esperando la respuesta del backend."}
                    </p>
                  </div>
                )}
                <BriefActions eventId={id} acked={brief.acked} doubtOpen={brief.doubt?.status === "open"} />
              </Card>
            </>
          )}
        </>
      )}
    </>
  );
}
