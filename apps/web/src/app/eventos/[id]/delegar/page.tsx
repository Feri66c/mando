import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DelegarForm, DelegationsBoard, type Candidate } from "@/components/operacion/delegar";
import { PageTitle, SectionTitle } from "@/components/operacion/ui";
import { formatDay, formatTime } from "@mando/core/time";
import { getAlerts, getDelegations, getEventContext, getRequirements, delegationMarks } from "@/lib/data";

export const metadata: Metadata = { title: "Delegar" };

/**
 * Delegar (decisión 119): elige pendientes, pásaselos por WhatsApp a quien los va a tramitar con un enlace
 * de 48 horas, y aprueba lo que te devuelva. Lo aprobado entra al expediente o levanta la alerta.
 */
export default async function DelegatePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ sel?: string }>;
}) {
  const { id } = await params;
  const { sel } = await searchParams;
  const ctx = await getEventContext(id);
  if (!ctx || !ctx.isTeam) notFound();
  const { event, user } = ctx;
  const [requirements, alerts, delegations] = await Promise.all([getRequirements(id), getAlerts(id), getDelegations(id)]);
  const tz = event.timezone;
  const marks = delegationMarks(delegations);
  const levelOk = event.level !== null && event.level <= 2;
  const isBackend = event.role === "backend";
  const when = (iso: string) => `${formatDay(iso, tz)} ${formatTime(iso, tz)}`;

  const candidates: Candidate[] = [
    ...requirements
      .filter((r) => r.status === "pending" && (!r.ownerId || r.ownerId === user.id || isBackend))
      .map((r) => ({
        id: r.id,
        kind: "requirement" as const,
        title: r.title,
        hint: [r.mandatory ? "No negociable" : null, r.dueAt ? `Vence ${when(r.dueAt)}` : null].filter(Boolean).join(" · ") || "Documento del expediente",
        dueText: r.dueAt ? when(r.dueAt) : null,
        busy: marks.get(r.id) ? `Delegado a ${marks.get(r.id)!.helper}` : null,
      })),
    ...(levelOk
      ? alerts
          .filter((a) => a.status !== "resolved" && a.entityType !== "requirement" && a.entityType !== "delegation_item" && a.ruleKey !== "documentos_por_subir")
          .map((a) => ({
            id: a.id,
            kind: "alert" as const,
            title: a.title,
            hint: a.detail ?? "Alerta abierta",
            dueText: null,
            busy: marks.get(a.id) ? `Delegada a ${marks.get(a.id)!.helper}` : null,
          }))
      : []),
  ];
  const preselected = (sel ?? "").split(",").filter(Boolean);
  const live = delegations.filter((d) => d.live || d.items.some((i) => i.status === "submitted"));
  const past = delegations.filter((d) => !live.includes(d));

  return (
    <>
      <PageTitle>Delegar</PageTitle>
      <p className="mt-1 text-base text-ink-muted">
        Elige solo lo que otra persona puede tramitar. Le llega por WhatsApp una imagen con esas tareas y un enlace que vale 48 horas. No necesita cuenta.
        Lo que suba te llega «Por aprobar».
      </p>

      {live.length > 0 && (
        <>
          <SectionTitle>Delegado</SectionTitle>
          <DelegationsBoard delegations={live} timeZone={tz} />
        </>
      )}

      <SectionTitle>Nuevo encargo</SectionTitle>
      <DelegarForm eventId={id} eventName={event.name} timeZone={tz} producer={user.fullName} candidates={candidates} preselected={preselected} />

      {past.length > 0 && (
        <details className="mt-8">
          <summary className="min-h-11 cursor-pointer content-center font-mono text-xs uppercase tracking-[0.16em] text-ink-muted">
            Encargos anteriores · {past.length}
          </summary>
          <div className="mt-2">
            <DelegationsBoard delegations={past} timeZone={tz} />
          </div>
        </details>
      )}
    </>
  );
}
