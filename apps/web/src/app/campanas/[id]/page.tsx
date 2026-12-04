import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AppHeader } from "@/components/brand";
import { getAdminOrgs, getCampaign, getCurrentUser, getMyLook, getMyOrgBrand } from "@/lib/data";
import { EVENT_STATUS_LABEL } from "@mando/core/labels";
import { formatDate, formatTime, zoneLabel, zonedDate } from "@mando/core/time";
import { actionCode, pointCode, summarizeCampaign } from "@mando/core/campaign";
import type { CampaignDate } from "@/lib/data";
import { AddActionForm, AddPointForm } from "./sumar";

export const metadata: Metadata = { title: "Campaña" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Un día AAAA-MM-DD como «mié 28 jul». */
const day = (d: string) =>
  new Intl.DateTimeFormat("es-PE", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).format(new Date(`${d}T12:00:00Z`));

/**
 * Decisiones 131 y 132: la campaña en un solo calendario. Cada acción muestra su rango, su día central y sus puntos
 * de activación; cada punto abre su evento. Las fechas sueltas (campañas de antes de la pieza 39) van aparte.
 */
export default async function CampaignPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ creado?: string; ficha?: string; refs?: string }>;
}) {
  const { id } = await params;
  const q = await searchParams;
  if (!UUID.test(id)) notFound();
  const user = await getCurrentUser();
  const [campaign, orgs, brand, look] = await Promise.all([
    getCampaign(id),
    getAdminOrgs(user.id),
    getMyOrgBrand(user.id),
    getMyLook(user.id),
  ]);
  if (!campaign) notFound();
  const isAdmin = orgs.some((o) => o.id === campaign.organizationId);
  const active = campaign.dates.filter((d) => !d.archived);
  const summary = summarizeCampaign(campaign.dates);
  const zone = active[0]?.timezone ?? campaign.dates[0]?.timezone ?? "America/Lima";
  const prefix = `${campaign.name} · `;
  const short = (name: string) => (name.startsWith(prefix) ? name.slice(prefix.length) : name);

  // Las fechas sueltas (sin acción) se agrupan por mes, como antes.
  const loose = active.filter((d) => !d.actionId || !campaign.actions.some((a) => a.id === d.actionId));
  const months = new Map<string, typeof active>();
  for (const d of loose) {
    const key = d.startsAt
      ? new Intl.DateTimeFormat("es-PE", { timeZone: d.timezone, month: "long", year: "numeric" }).format(new Date(d.startsAt))
      : "Sin fecha";
    months.set(key, [...(months.get(key) ?? []), d]);
  }
  const pointsOf = (actionId: string) =>
    active.filter((d) => d.actionId === actionId).sort((x, y) => (x.pointPosition ?? 0) - (y.pointPosition ?? 0));
  const lastAction = campaign.actions[campaign.actions.length - 1];
  const last = [...active].reverse().find((d) => d.startsAt);
  const link = (d: CampaignDate) => (isAdmin ? `/panel/${d.id}` : `/eventos/${d.id}`);

  return (
    <>
      <AppHeader userName={user.fullName} brand={brand} face={look.faceUrl} />
      <main className="mx-auto max-w-3xl px-4 py-6">
        <Link href="/eventos" className="text-sm text-ink-muted underline-offset-4 hover:underline">
          ← Mis eventos
        </Link>
        <p className="mt-3 font-mono text-xs uppercase tracking-[0.16em] text-gold-500">
          Campaña{campaign.code ? ` · ${campaign.code}` : ""}
        </p>
        <h1 className="font-display text-[30px] font-bold leading-tight">{campaign.name}</h1>
        {campaign.clientName && <p className="mt-1 text-base text-ink-muted">{campaign.clientName}</p>}
        {q.creado && (
          <p role="status" className="brief-estado mt-4" data-ok="">
            Campaña creada
            {campaign.actions.length
              ? ` con ${campaign.actions.length} ${campaign.actions.length === 1 ? "acción" : "acciones"} y ${active.length} ${active.length === 1 ? "punto" : "puntos"}`
              : ` con ${active.length} ${active.length === 1 ? "fecha" : "fechas"}`}
            . Entra a cada punto para invitar a su equipo.
            {q.ficha ? " La ficha no se guardó en alguna fecha: complétala en su panel." : ""}
            {q.refs ? " Algunas referencias no se subieron." : ""}
          </p>
        )}

        <section aria-label="Resumen de la campaña" className="campana-resumen mt-5">
          <div>
            <span className="campana-dato">{campaign.actions.length || summary.total}</span>
            <span className="campana-etiqueta">{campaign.actions.length ? "acciones" : "fechas"}</span>
          </div>
          {campaign.actions.length > 0 && (
            <div>
              <span className="campana-dato">{summary.total}</span>
              <span className="campana-etiqueta">puntos</span>
            </div>
          )}
          <div>
            <span className="campana-dato">{summary.live}</span>
            <span className="campana-etiqueta">en vivo</span>
          </div>
          {campaign.actions.length === 0 && (
            <div>
              <span className="campana-dato">{summary.closed}</span>
              <span className="campana-etiqueta">cerradas</span>
            </div>
          )}
          <div data-alerta={summary.openAlerts > 0 ? "" : undefined}>
            <span className="campana-dato">{summary.openAlerts}</span>
            <span className="campana-etiqueta">alertas abiertas</span>
          </div>
        </section>
        <div className="mt-3" aria-label={`Avance: ${summary.progress}% cerrado`}>
          <div className="campana-barra">
            <span style={{ width: `${summary.progress}%` }} />
          </div>
          <p className="mt-1 text-xs text-ink-muted">
            {summary.progress}% de la campaña cerrada
            {summary.first && summary.last
              ? ` · del ${formatDate(summary.first, zone)} al ${formatDate(summary.last, zone)} (hora de ${zoneLabel(zone)})`
              : ""}
          </p>
        </div>

        {campaign.actions.map((a) => {
          const points = pointsOf(a.id);
          const code = campaign.code ? actionCode(campaign.code, a.position) : null;
          return (
            <section key={a.id} className="campana-accion mt-6" aria-label={`Acción ${a.position}: ${a.name}`}>
              <p className="campana-fecha-n">
                Acción {a.position}
                {code ? ` · ${code}` : ""}
              </p>
              <h2 className="font-display text-xl font-bold leading-snug">{a.name}</h2>
              <p className="mt-1 text-sm text-ink-muted">
                {a.startsOn === a.endsOn ? day(a.startsOn) : `Del ${day(a.startsOn)} al ${day(a.endsOn)}`}
                {" · "}
                <span className="font-semibold text-ink">
                  Día central: {formatDate(a.centralAt, zone)}, {formatTime(a.centralAt, zone)}
                </span>
              </p>
              <ul className="mt-3 space-y-2">
                {points.map((d) => (
                  <li key={d.id}>
                    <Link
                      href={link(d)}
                      className="campana-dia"
                      data-proxima={summary.nextId === d.id ? "" : undefined}
                      data-cerrada={d.status === "closed" ? "" : undefined}
                    >
                      <span className="campana-dia-fecha">
                        <span className="block text-xl font-bold leading-none">P{d.pointPosition ?? "·"}</span>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-display text-lg font-semibold leading-snug">
                          {[d.city, d.venueName].filter(Boolean).join(" · ") || "Punto sin ubicación"}
                        </span>
                        <span className="block text-sm text-ink-muted">
                          {[d.lead ? `Responsable: ${d.lead}` : null, EVENT_STATUS_LABEL[d.status], campaign.code && d.pointPosition ? pointCode(campaign.code, a.position, d.pointPosition) : null]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </span>
                      {summary.nextId === d.id && <span className="campana-chip">Próxima</span>}
                      {d.openAlerts > 0 && <span className="campana-chip" data-alerta="">{d.openAlerts} alerta{d.openAlerts > 1 ? "s" : ""}</span>}
                    </Link>
                  </li>
                ))}
                {points.length === 0 && <li className="text-sm text-ink-muted">Sin puntos a la vista.</li>}
              </ul>
              {isAdmin && <AddPointForm actionId={a.id} />}
            </section>
          );
        })}

        {months.size > 0 && campaign.actions.length > 0 && <h2 className="bloque-titulo mt-8">Fechas sueltas</h2>}
        {Array.from(months.entries()).map(([month, list]) => (
          <section key={month} className="mt-6">
            <h2 className="bloque-titulo capitalize">{month}</h2>
            <ul className="mt-2 space-y-2">
              {list.map((d) => (
                <li key={d.id}>
                  <Link
                    href={link(d)}
                    className="campana-dia"
                    data-proxima={summary.nextId === d.id ? "" : undefined}
                    data-cerrada={d.status === "closed" ? "" : undefined}
                  >
                    <span className="campana-dia-fecha">
                      {d.startsAt ? (
                        <>
                          <span className="block text-2xl font-bold leading-none">{zonedDate(d.startsAt, d.timezone).slice(8)}</span>
                          <span className="block text-xs uppercase">{formatDate(d.startsAt, d.timezone).split(" ")[0]}</span>
                        </>
                      ) : (
                        "—"
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-display text-lg font-semibold leading-snug">{short(d.name)}</span>
                      <span className="block text-sm text-ink-muted">
                        {[d.startsAt ? formatTime(d.startsAt, d.timezone) : null, d.venueName, EVENT_STATUS_LABEL[d.status]]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                    {summary.nextId === d.id && <span className="campana-chip">Próxima</span>}
                    {d.openAlerts > 0 && <span className="campana-chip" data-alerta="">{d.openAlerts} alerta{d.openAlerts > 1 ? "s" : ""}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {active.length === 0 && <p className="mt-6 text-sm text-ink-muted">Esta campaña no tiene puntos a la vista.</p>}

        {isAdmin && (
          <section className="mt-8">
            <h2 className="bloque-titulo">Sumar acción</h2>
            <AddActionForm
              campaignId={campaign.id}
              timezone={zone}
              lastEnd={lastAction?.endsOn ?? (last?.startsAt ? zonedDate(last.startsAt, last.timezone) : "")}
              lastHour={lastAction ? formatTime(lastAction.centralAt, zone) : last?.startsAt ? formatTime(last.startsAt, last.timezone) : ""}
            />
          </section>
        )}

        {campaign.brief && (
          <details className="mt-8">
            <summary className="min-h-11 cursor-pointer font-mono text-sm uppercase tracking-[0.14em] text-ink-muted">Brief madre</summary>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">{campaign.brief}</p>
          </details>
        )}
      </main>
    </>
  );
}
