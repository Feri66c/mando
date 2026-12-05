import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageTitle } from "@/components/operacion/ui";
import { getEventContext } from "@/lib/data";
import { getDocEvent, getTemplates } from "@/lib/documentos";
import { TemplateEditor } from "@/components/documentos/template-editor";
import { builtinByKey } from "@mando/core/master-docs";

export const metadata: Metadata = { title: "Ajustar molde" };

/** El productor general ajusta un molde de MANDO o crea uno propio (decisión 146). Vale para toda su productora. */
export default async function TemplateEditPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ clave?: string }> }) {
  const { id } = await params;
  const { clave } = await searchParams;
  const ctx = await getEventContext(id);
  if (!ctx || !ctx.isTeam) notFound();
  const event = await getDocEvent(id);
  if (!event || !event.isOrgAdmin) notFound();
  const { templates, rows } = await getTemplates(event.orgId, true);
  const t = clave ? templates.find((x) => x.key === clave) : null;
  if (clave && !t) notFound();
  const row = clave ? rows.find((r) => r.key === clave) : null;
  const builtin = clave ? builtinByKey(clave) : undefined;
  return (
    <>
      <Link href={`/eventos/${id}/documentos`} className="text-sm text-ink-muted underline underline-offset-4">
        ← Documentos máster
      </Link>
      <PageTitle>{t ? `Ajustar «${t.title}»` : "Molde propio"}</PageTitle>
      <p className="mt-1 text-sm text-ink-muted">Lo que guardes aquí vale para todos los eventos de {event.orgName}. Los documentos ya generados no cambian.</p>
      <TemplateEditor
        eventId={id}
        orgId={event.orgId}
        templateKey={t?.key ?? null}
        builtin={Boolean(builtin)}
        customized={Boolean(row && (row.clauses || row.file_path || row.summary || !row.active))}
        initial={{
          title: t?.title ?? "",
          prefix: t?.prefix ?? "",
          summary: t?.summary ?? "",
          clauses: t?.clauses ?? "",
          active: row ? row.active : true,
          fileName: t?.fileName ?? null,
        }}
        placeholders={(t?.fields ?? builtin?.fields ?? []).map((f) => ({ key: f.key, label: f.label }))}
      />
    </>
  );
}
