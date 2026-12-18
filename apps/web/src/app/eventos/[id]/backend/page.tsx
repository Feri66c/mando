import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BudgetExtraDecision, ClientNoticeForm, DeadlineForm, InstructionForm, RoleReview, TechNaReview } from "@/components/operacion/ajustes";
import { LogList } from "@/components/operacion/blocks";
import { BrandForm, BrandRemove, ModalityForm } from "@/components/operacion/cadena";
import { Semaforo } from "@/components/operacion/semaforo";
import { DesignModeToggle } from "@/components/operacion/modo-diseno";
import { LifecycleButton } from "@/components/operacion/ciclo";
import { RouteFromBrief } from "@/components/operacion/ruta-ia";
import { Card, Empty, PageTitle, SectionTitle } from "@/components/operacion/ui";
import { brandKindLabel } from "@mando/core/command";
import { BUDGET_EXTRA_LABEL, NOTICE_LABEL } from "@mando/core/data";
import { formatTime } from "@mando/core/time";
import { getBrands, getBriefDoubts, getBudget, getClientNotices, getEventContext, getEventOrganization, getLog, getPlanning, getPlanningDeadline, getRoleCatalog, getTechItems } from "@/lib/data";

export const metadata: Metadata = { title: "Backend" };

const OBSERVATIONS = ["Factura no pagada", "Adelanto no generado"] as const;
const NOTICE_COLOR = { ok: "text-ok", observation: "text-[var(--naranja)]", unconfirmed: "text-gold-300" } as const;

/**
 * Backend del evento (decisiones 45 a 48): lo que espera su revisión, las instrucciones al productor,
 * los avisos al cliente y las ocurrencias internas, que se quedan para el aprendizaje.
 */
export default async function BackendPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getEventContext(id);
  if (!ctx || ctx.event.role !== "backend") notFound();
  const { event, criticality } = ctx;
  const closed = event.status === "closed";
  const [brands, planning, tech, budget, doubts, notices, hours, log] = await Promise.all([
    getBrands(id),
    getPlanning(id),
    getTechItems(id),
    getBudget(id),
    getBriefDoubts(id),
    getClientNotices(id),
    getPlanningDeadline(id),
    getLog(id, 8),
  ]);
  const organizationId = await getEventOrganization(id);
  const rolesPending = (organizationId ? await getRoleCatalog(organizationId) : []).filter((r) => r.status === "pending");
  const naPending = tech.filter((t) => t.naRequested);
  const extrasPending = (budget?.extras ?? []).filter((x) => x.status === "requested");
  const doubtsOpen = doubts.filter((d) => d.status === "open");
  const waiting = naPending.length + extrasPending.length + doubtsOpen.length + rolesPending.length;

  return (
    <>
      <PageTitle>Backend</PageTitle>
      <p className="mb-3 mt-1 text-sm text-ink-muted">Desde aquí das instrucciones al productor e informas al cliente.</p>
      <Link
        href={`/eventos/${id}/torre`}
        className="mb-3 flex min-h-12 items-center justify-between gap-3 rounded-card border border-line px-4 text-sm font-semibold"
      >
        <span>Torre de control · el evento completo en una pantalla</span>
        <span aria-hidden>→</span>
      </Link>
      <Link
        href={`/cliente/${id}`}
        className="mb-3 flex min-h-12 items-center justify-between gap-3 rounded-card border border-gold-300/60 px-4 text-sm font-semibold text-gold-300"
      >
        <span>Ver como cliente · el Mando Cliente que tú entregas</span>
        <span aria-hidden>→</span>
      </Link>
      {!closed && <DesignModeToggle eventId={id} on={planning.designMode} />}
      {!closed && event.status !== "live" && <LifecycleButton eventId={id} mode="start" />}

      {!closed && event.status !== "live" && (
        <>
          <SectionTitle>Hoja de ruta desde el brief</SectionTitle>
          <Card>
            <RouteFromBrief eventId={id} startsAt={event.startsAt} timezone={event.timezone} />
          </Card>
        </>
      )}

      <SectionTitle>Te esperan</SectionTitle>
      {waiting === 0 ? (
        <Empty>Nada espera tu revisión.</Empty>
      ) : (
        <ul className="grid gap-2">
          {naPending.map((t) => (
            <li key={t.id}>
              <Card>
                <p className="font-mono text-xs font-semibold uppercase tracking-[0.12em] text-[var(--naranja)]">No aplica · por revisar</p>
                <p className="mt-1 font-semibold">{t.title}</p>
                <p className="text-sm text-ink-muted">{t.mandatory ? "Es obligatorio. Si dices que sí aplica, se levanta un Red Flag." : "No es obligatorio."}</p>
                {!closed && <TechNaReview itemId={t.id} title={t.title} />}
              </Card>
            </li>
          ))}
          {extrasPending.map((x) => (
            <li key={x.id}>
              <Card>
                <p className="font-mono text-xs font-semibold uppercase tracking-[0.12em] text-gold-300">Adicional solicitado</p>
                <p className="mt-1 font-semibold">{BUDGET_EXTRA_LABEL[x.kind]}</p>
                {x.note && <p className="text-sm text-ink-muted">«{x.note}»</p>}
                {!closed && <BudgetExtraDecision extraId={x.id} label={BUDGET_EXTRA_LABEL[x.kind]} />}
              </Card>
            </li>
          ))}
          {rolesPending.map((r) => (
            <li key={r.id}>
              <Card>
                <p className="font-mono text-xs font-semibold uppercase tracking-[0.12em] text-gold-300">Cargo propuesto</p>
                <p className="mt-1 font-semibold">{r.name}</p>
                <p className="text-sm text-ink-muted">{r.proposedByName ? `Lo propone ${r.proposedByName}. ` : ""}Si lo apruebas, queda en la lista de cargos de todos.</p>
                <RoleReview roleId={r.id} name={r.name} />
              </Card>
            </li>
          ))}
          {doubtsOpen.map((d) => (
            <li key={d.id}>
              <Card>
                <p className="font-mono text-xs font-semibold uppercase tracking-[0.12em] text-ice-300">Duda sobre el brief</p>
                <p className="mt-1 font-semibold">{d.who}</p>
                <p className="text-sm">«{d.question}»</p>
                <Link href={`/panel/${id}`} className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-gold-300 underline underline-offset-4">
                  Responder en el panel
                </Link>
              </Card>
            </li>
          ))}
        </ul>
      )}

      {!closed && (
        <>
          <SectionTitle>Reglas</SectionTitle>
          <Card>
            <p className="mb-3 text-sm text-ink-muted">
              Lo que no sea obligatorio se completa hasta este plazo. Al aplicarlo, lo que siga pendiente levanta un Red Flag.
            </p>
            <DeadlineForm eventId={id} hours={hours} />
          </Card>

          <SectionTitle>Instrucción al productor</SectionTitle>
          <Card>
            <InstructionForm eventId={id} />
          </Card>
        </>
      )}

      <SectionTitle href={`/eventos/${id}/mando`} linkLabel="Cadena de mando">
        Marcas y modalidad
      </SectionTitle>
      <Card>
        <p className="mb-3 text-sm text-ink-muted">
          Las marcas aparecen arriba, junto al nombre del evento, para todo el equipo y para el cliente. Sube el logo oficial que te dio la marca.
        </p>
        {brands.length > 0 && (
          <ul aria-label="Marcas cargadas" className="mb-4 divide-y divide-line">
            {brands.map((b) => (
              <li key={b.id} className="flex items-center gap-3 py-2">
                {b.logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={b.logoUrl} alt="" className="h-9 w-16 shrink-0 rounded-md bg-white object-contain px-1.5 py-1" />
                ) : (
                  <span aria-hidden className="flex h-9 w-16 shrink-0 items-center justify-center rounded-md border border-dashed border-line text-[10px] uppercase tracking-wider text-ink-muted">
                    Sin logo
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{b.name}</p>
                  <p className="text-xs text-ink-muted">{brandKindLabel(b.kind)}</p>
                </div>
                {!closed && <BrandRemove brandId={b.id} name={b.name} />}
              </li>
            ))}
          </ul>
        )}
        {!closed && (
          <>
            <BrandForm eventId={id} />
            <div className="mt-4 border-t border-line pt-4">
              <ModalityForm eventId={id} modality={event.modality} agency={event.agencyName} />
            </div>
          </>
        )}
      </Card>

      <SectionTitle>Informar al cliente</SectionTitle>
      <Card>
        <Semaforo elements={planning.elements} />
        <p className="mt-2 text-sm text-ink-muted">
          El avance lo decide el sistema. Cuando un hito se cumple, el cliente recibe su «Todo OK» sin que nadie lo escriba.
        </p>
        {!closed && (
          <div className="mt-4 border-t border-line pt-4">
            <ClientNoticeForm eventId={id} presets={OBSERVATIONS} />
          </div>
        )}
      </Card>

      <SectionTitle>Lo que ve el cliente</SectionTitle>
      {notices.length === 0 ? (
        <Empty>Todavía no hay avisos para el cliente.</Empty>
      ) : (
        <Card>
          <ul aria-label="Avisos al cliente" className="divide-y divide-line">
            {notices.slice(0, 8).map((n) => (
              <li key={n.id} className="py-2">
                <p className={`font-mono text-xs font-semibold uppercase tracking-wider ${NOTICE_COLOR[n.kind]}`}>
                  {NOTICE_LABEL[n.kind]} · {formatTime(n.createdAt, event.timezone)}
                </p>
                <p className="leading-snug">{n.body}</p>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <SectionTitle href={`/eventos/${id}/bitacora`} linkLabel="Bitácora completa">
        Ocurrencias internas
      </SectionTitle>
      <p className="mb-2 text-sm text-ink-muted">Se quedan con el equipo, para el aprendizaje. El cliente no las ve.</p>
      <LogList entries={log} timeZone={event.timezone} config={criticality} />
    </>
  );
}
