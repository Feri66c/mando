import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageTitle } from "@/components/operacion/ui";
import { getEventContext } from "@/lib/data";
import { getDocEvent, getTemplates } from "@/lib/documentos";
import { DocForm } from "@/components/documentos/doc-form";

export const metadata: Metadata = { title: "Llenar documento" };

/** Llenar un molde y firmarlo con el dedo (decisión 144). */
export default async function NewDocPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ molde?: string }> }) {
  const { id } = await params;
  const { molde } = await searchParams;
  const ctx = await getEventContext(id);
  if (!ctx || !ctx.isTeam) notFound();
  const event = await getDocEvent(id);
  if (!event) notFound();
  const { templates } = await getTemplates(event.orgId);
  const t = templates.find((x) => x.key === molde);
  if (!t) notFound();
  // Lo de la producción ya viene puesto: quien llena y su productora. En un cargo, la producción es la que recibe.
  const side = t.key === "cargo-recepcion" ? "recibe" : "entrega";
  const initial: Record<string, string> = {
    [`${side}_nombre`]: ctx.user.fullName ?? "",
    [`${side}_empresa`]: event.orgName,
    [`${side}_cargo`]: ctx.event.title ?? "",
    territorio: t.expires ? "Perú" : "",
    contraprestacion: t.expires ? "Gratuita" : "",
  };
  return (
    <>
      <Link href={`/eventos/${id}/documentos`} className="text-sm text-ink-muted underline underline-offset-4">
        ← Documentos máster
      </Link>
      <PageTitle>{t.title}</PageTitle>
      <p className="mt-1 text-sm text-ink-muted">{t.summary}</p>
      <DocForm
        eventId={id}
        eventName={event.name}
        template={{ key: t.key, title: t.title, prefix: t.prefix, fields: t.fields, clauses: t.clauses, signers: t.signers, items: t.items, expires: t.expires }}
        initial={initial}
      />
    </>
  );
}
