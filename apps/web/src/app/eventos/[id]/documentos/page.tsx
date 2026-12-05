import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, Empty, PageTitle, SectionTitle, buttonGhost, buttonSecondary } from "@/components/operacion/ui";
import { getEventContext } from "@/lib/data";
import { getDocEvent, getDocuments, getEventFiles, getTemplates, templateFileUrl } from "@/lib/documentos";
import { FileArchive } from "@/components/documentos/file-archive";
import { CATEGORY_LABEL, CATEGORY_ORDER, FILE_CATEGORIES, rightsStatus } from "@mando/core/master-docs";
import { formatDate, formatTime, zonedDate } from "@mando/core/time";

export const metadata: Metadata = { title: "Documentos máster" };

const DRAWERS = [
  { key: "moldes", label: "Moldes de rigor" },
  { key: "generados", label: "Generados" },
  { key: "archivo", label: "Archivo del evento" },
] as const;

const RIGHTS_TONE: Record<string, string> = {
  vigente: "text-ok",
  por_vencer: "text-gold-300",
  vencido: "text-critical",
  anulado: "text-ink-muted",
};

/**
 * Documentos máster (decisión 146): los moldes de rigor a un toque, lo generado con su número y sus firmas,
 * y el archivo del día a día ordenado por tipo. Solo el equipo del evento.
 */
export default async function MasterDocsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ cajon?: string }> }) {
  const { id } = await params;
  const { cajon } = await searchParams;
  const ctx = await getEventContext(id);
  if (!ctx || !ctx.isTeam) notFound();
  const event = await getDocEvent(id);
  if (!event) notFound();
  const drawer = DRAWERS.some((d) => d.key === cajon) ? cajon! : "moldes";
  const [{ templates }, docs, files] = await Promise.all([
    getTemplates(event.orgId),
    getDocuments(id),
    drawer === "archivo" ? getEventFiles(id) : Promise.resolve([]),
  ]);
  const today = zonedDate(new Date().toISOString(), event.timezone);
  const rightsAlerts = docs
    .filter((d) => d.validUntil && d.status === "vigente")
    .map((d) => ({ d, s: rightsStatus(d.validUntil, today) }))
    .filter((x) => x.s.key !== "vigente");
  const fileUrls = drawer === "moldes" ? await Promise.all(templates.map((t) => templateFileUrl(t.filePath))) : [];
  const base = `/eventos/${id}/documentos`;

  return (
    <>
      <PageTitle>Documentos máster</PageTitle>
      <p className="mt-1 text-sm text-ink-muted">
        Te piden un cargo, un acta o un permiso de imagen: lo llenas aquí, firman con el dedo y sale con número, hora del servidor y huella.
      </p>

      <nav className="mt-4 grid grid-cols-3 gap-1 rounded-full bg-surface-100 p-1" aria-label="Cajones">
        {DRAWERS.map((d) => (
          <Link
            key={d.key}
            href={`${base}?cajon=${d.key}`}
            aria-current={drawer === d.key ? "page" : undefined}
            className={`flex min-h-11 items-center justify-center rounded-full px-2 text-center text-sm font-semibold ${drawer === d.key ? "bg-gold-500 text-navy-950" : "text-ink"}`}
          >
            {d.label}
            {d.key === "generados" && docs.length > 0 && <span className="ml-1 font-mono text-xs">({docs.length})</span>}
          </Link>
        ))}
      </nav>

      {rightsAlerts.length > 0 && (
        <Card className="mt-4 border border-gold-300/40">
          <p className="font-semibold">Derechos de imagen que piden atención</p>
          <ul className="mt-2 grid gap-1 text-sm">
            {rightsAlerts.map(({ d, s }) => (
              <li key={d.id}>
                <Link href={`/documento/${d.id}`} className="underline underline-offset-4">
                  {d.number} · {d.data.menor_nombre || d.data.titular_nombre}
                </Link>{" "}
                <span className={RIGHTS_TONE[s.key]}>{s.label}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {drawer === "moldes" && (
        <>
          {CATEGORY_ORDER.map((cat) => {
            const list = templates.map((t, i) => ({ t, url: fileUrls[i] })).filter((x) => x.t.category === cat);
            if (!list.length) return null;
            return (
              <section key={cat}>
                <SectionTitle>{CATEGORY_LABEL[cat]}</SectionTitle>
                <ul className="grid gap-2">
                  {list.map(({ t, url }) => (
                    <li key={t.key}>
                      <Card>
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="font-semibold">{t.title}</p>
                            <p className="text-sm text-ink-muted">{t.summary}</p>
                          </div>
                          <span className="shrink-0 font-mono text-xs text-gold-300">{t.prefix}-0000</span>
                        </div>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <Link href={`${base}/nuevo?molde=${t.key}`} className={buttonSecondary}>
                            Llenar y firmar
                          </Link>
                          <Link href={`/documento/molde/${id}/${t.key}`} className={buttonGhost}>
                            Imprimir en blanco
                          </Link>
                          {url && (
                            <a href={url} className={buttonGhost} target="_blank" rel="noopener">
                              Bajar {t.fileName ?? "archivo del molde"}
                            </a>
                          )}
                          {event.isOrgAdmin && (
                            <Link href={`${base}/molde?clave=${t.key}`} className="inline-flex min-h-11 items-center px-2 text-sm text-ink-muted underline underline-offset-4">
                              Ajustar
                            </Link>
                          )}
                        </div>
                      </Card>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
          {event.isOrgAdmin && (
            <div className="mt-6 flex flex-wrap gap-2">
              <Link href={`${base}/molde`} className={buttonSecondary}>
                ＋ Subir o crear un molde propio
              </Link>
            </div>
          )}
          <p className="mt-6 text-xs text-ink-muted">
            Los textos son modelos de referencia para Perú. Ajústalos con tu asesor legal: el productor general los cambia en «Ajustar» y valen para toda tu productora.
          </p>
        </>
      )}

      {drawer === "generados" && (
        <>
          <SectionTitle>Generados en este evento</SectionTitle>
          {docs.length === 0 ? (
            <Empty>Todavía no hay documentos. Abre «Moldes de rigor» y llena el que te pidan.</Empty>
          ) : (
            <ul className="grid gap-2">
              {docs.map((d) => {
                const signed = d.signers.filter((s) => d.signatures[s.role]).length;
                const rights = d.validUntil ? rightsStatus(d.validUntil, today, d.status === "anulado") : null;
                return (
                  <li key={d.id}>
                    <Link href={`/documento/${d.id}`} className="block rounded-card bg-surface-100 px-4 py-3 hover:bg-surface-200">
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="font-mono text-sm font-semibold text-gold-300">{d.number}</span>
                        <span className="text-xs text-ink-muted">
                          {formatDate(d.createdAt, event.timezone)} · {formatTime(d.createdAt, event.timezone)}
                        </span>
                      </div>
                      <p className={`font-semibold ${d.status === "anulado" ? "line-through opacity-60" : ""}`}>{d.templateTitle}</p>
                      <p className="text-sm text-ink-muted">
                        {[d.data.recibe_nombre || d.data.menor_nombre || d.data.titular_nombre, d.data.entrega_nombre].filter(Boolean).join(" · ")}
                      </p>
                      <p className="mt-1 text-xs">
                        {d.status === "anulado" ? (
                          <span className="text-critical">Anulado</span>
                        ) : (
                          <span className={signed === d.signers.length ? "text-ok" : "text-gold-300"}>
                            {signed === d.signers.length ? "Firmado por todos" : `Firmas ${signed} de ${d.signers.length}`}
                          </span>
                        )}
                        {rights && <span className={`ml-3 ${RIGHTS_TONE[rights.key]}`}>{rights.label}</span>}
                        {d.purpose && <span className="ml-3 text-ink-muted">Uso: {d.purpose}</span>}
                      </p>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      {drawer === "archivo" && (
        <FileArchive
          eventId={id}
          canRemoveAll={ctx.event.role === "backend"}
          me={ctx.user.id}
          categories={FILE_CATEGORIES.map((c) => ({ key: c.key, label: c.label }))}
          files={files.map((f) => ({ ...f, when: `${formatDate(f.uploadedAt, event.timezone)} · ${formatTime(f.uploadedAt, event.timezone)}` }))}
        />
      )}
    </>
  );
}
