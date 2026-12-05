import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EvidenceGrid } from "@/components/operacion/blocks";
import { EvidenceUploader } from "@/components/operacion/evidence-uploader";
import { Card, PageTitle, SectionTitle } from "@/components/operacion/ui";
import { ParaElCliente } from "@/components/cliente/backend";
import { getClientPicks, getEventContext, getEvidences } from "@/lib/data";

export const metadata: Metadata = { title: "Evidencias" };

export default async function EvidencesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getEventContext(id);
  if (!ctx) notFound();
  const isBackend = ctx.event.role === "backend";
  const [evidences, picks] = await Promise.all([getEvidences(id), isBackend ? getClientPicks(id) : Promise.resolve(null)]);
  return (
    <>
      <PageTitle>Evidencias</PageTitle>
      <p className="mt-1 text-sm text-ink-muted">Cada evidencia guarda la hora del servidor y una huella que prueba que no se tocó.</p>
      {ctx.isTeam && (
        <>
          <SectionTitle>Nueva evidencia</SectionTitle>
          <Card>
            <EvidenceUploader eventId={id} />
          </Card>
        </>
      )}
      <SectionTitle>Registradas</SectionTitle>
      {isBackend && (
        <p className="-mt-1 mb-3 text-sm text-ink-muted">
          Toca «Mostrar al cliente» en las mejores fotos: solo esas salen en la galería del Mando Cliente.
        </p>
      )}
      <EvidenceGrid
        items={evidences}
        timeZone={ctx.event.timezone}
        isTeam={ctx.isTeam}
        extra={
          picks
            ? (ev) => {
                const pick = picks.get(`evidence:${ev.id}`);
                return (
                  <ParaElCliente eventId={id} kind="evidence" refId={ev.id} shown={pick?.shown ?? false} stage={pick?.stage ?? null} photo={ev.kind === "photo" || ev.kind === "video"} />
                );
              }
            : undefined
        }
      />
    </>
  );
}
