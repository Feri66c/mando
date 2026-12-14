import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertCard, LogList } from "@/components/operacion/blocks";
import { Empty, PageTitle, SectionTitle } from "@/components/operacion/ui";
import { ITEM_STATUS_LABEL } from "@mando/core/labels";
import { nowAndNext } from "@mando/core/route";
import { formatDay, formatTime, zonedDate } from "@mando/core/time";
import { getAlerts, getEventContext, getLog, getPlanning, getRouteItems, type RouteItem } from "@/lib/data";

export const metadata: Metadata = { title: "Torre de control" };

/** El estado llena la celda con su color, para leer la columna de un vistazo. */
const STATUS_CELL: Record<RouteItem["status"], string> = {
  pending: "bg-surface-200 text-ink",
  in_progress: "bg-gold-500 text-navy-950",
  done: "bg-ok text-navy-950",
  at_risk: "bg-[var(--naranja)] text-navy-950",
  moved: "bg-ice-500 text-navy-950",
  cancelled: "bg-surface-200 text-ink-muted",
};

function Board({ title, tone, items, base, timeZone, today }: { title: string; tone: string; items: RouteItem[]; base: string; timeZone: string; today: string }) {
  return (
    <section aria-label={title} className="mb-6">
      <h2 className={`mb-2 flex items-baseline gap-2 font-display text-lg font-semibold ${tone}`}>
        {title}
        <span className="font-mono text-sm font-normal text-ink-muted">{items.length}</span>
      </h2>
      {items.length === 0 ? (
        <Empty>Nada por ahora.</Empty>
      ) : (
        <div className="overflow-x-auto rounded-card bg-surface-100">
          <table className="torre-tabla">
            <thead>
              <tr>
                <th scope="col">Hora</th>
                <th scope="col">Actividad</th>
                <th scope="col">Área</th>
                <th scope="col" className="torre-estado">
                  Estado
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.id}>
                  <td className="font-mono text-ink-muted">
                    {zonedDate(i.currentStart, timeZone) !== today && <span className="block text-[13px] leading-tight">{formatDay(i.currentStart, timeZone)}</span>}
                    <span className="whitespace-nowrap">
                      {formatTime(i.currentStart, timeZone)} – {formatTime(i.currentEnd, timeZone)}
                    </span>
                  </td>
                  <th scope="row">
                    <Link href={`${base}/actividad/${i.id}`} className="inline-flex min-h-11 items-center font-medium underline-offset-4 hover:underline">
                      {i.title}
                    </Link>
                    {i.isMilestone && <span className="ml-2 font-mono text-[13px] font-semibold uppercase text-gold-300">clave</span>}
                  </th>
                  <td className="text-ink-muted">{i.areaName ?? "—"}</td>
                  <td className={`torre-estado ${STATUS_CELL[i.status]}`}>{ITEM_STATUS_LABEL[i.status]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/**
 * Torre de control (decisión 159): el evento completo en una pantalla para el backend.
 * En escritorio usa el ancho: la hoja de ruta por estado a la izquierda; alertas y bitácora a la derecha.
 * Solo lee: las acciones siguen en sus pantallas.
 */
export default async function TowerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getEventContext(id);
  if (!ctx || ctx.event.role !== "backend") notFound();
  const { event, criticality } = ctx;
  const [items, alerts, log, planning] = await Promise.all([getRouteItems(id), getAlerts(id), getLog(id, 10), getPlanning(id)]);
  const base = `/eventos/${id}`;
  const today = zonedDate(new Date().toISOString(), event.timezone);
  const live = items.filter((i) => i.status !== "cancelled").sort((a, b) => a.currentStart.localeCompare(b.currentStart));
  const { current } = nowAndNext(live, new Date());
  const done = live.filter((i) => i.status === "done");
  const upcoming = live.filter((i) => i.status !== "done" && i.id !== current?.id);
  const moved = live.filter((i) => i.currentStart !== i.plannedStart).length;
  // Igual que en «Hoy»: en modo diseño las alertas automáticas quedan en pausa.
  const open = alerts.filter((a) => a.status !== "resolved" && !(planning.designMode && a.ruleKey)).sort((a, b) => b.level - a.level);
  const critical = open.filter((a) => a.level >= 3).length;
  const kpis = [
    { label: "Avance", value: `${done.length} / ${live.length}`, note: "actividades listas", tone: "" },
    { label: "Alertas abiertas", value: String(open.length), note: critical > 0 ? `${critical} de nivel crítico o más` : "ninguna crítica", tone: critical > 0 ? "text-critical" : "" },
    { label: "Cambios de hora", value: String(moved), note: moved === 0 ? "todo según el plan" : "actividades fuera de su hora original", tone: moved > 0 ? "text-[var(--naranja)]" : "" },
  ];

  return (
    <div className="torre">
      <PageTitle
        aside={
          <Link href={`${base}/backend`} className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4">
            Backend
          </Link>
        }
      >
        Torre de control
      </PageTitle>
      <p className="mb-4 mt-1 text-sm text-ink-muted">El evento completo en una pantalla. Para actuar, entra a la actividad o a la alerta.</p>

      <dl className="mb-6 grid gap-3 sm:grid-cols-3">
        {kpis.map((k) => (
          <div key={k.label} className="rounded-card bg-surface-100 p-4">
            <dt className="text-sm text-ink-muted">{k.label}</dt>
            <dd className={`mt-1 font-mono text-3xl font-semibold leading-none ${k.tone}`}>{k.value}</dd>
            <dd className="mt-1.5 text-sm text-ink-muted">{k.note}</dd>
          </div>
        ))}
      </dl>

      <div className="torre-rejilla">
        <div className="min-w-0">
          <Board title="Ahora" tone="text-gold-300" items={current ? [current] : []} base={base} timeZone={event.timezone} today={today} />
          <Board title="Sigue" tone="text-ice-300" items={upcoming} base={base} timeZone={event.timezone} today={today} />
          <Board title="Listo" tone="text-ok" items={done} base={base} timeZone={event.timezone} today={today} />
        </div>
        <aside className="min-w-0">
          <SectionTitle href={`${base}/alertas`} linkLabel="Ver alertas">
            Alertas abiertas
          </SectionTitle>
          {open.length === 0 ? (
            <Empty>Sin alertas activas.</Empty>
          ) : (
            <ul className="grid gap-2">
              {open.slice(0, 5).map((a) => (
                <AlertCard key={a.id} alert={a} config={criticality} timeZone={event.timezone} />
              ))}
            </ul>
          )}
          <SectionTitle href={`${base}/bitacora`} linkLabel="Bitácora completa">
            Bitácora
          </SectionTitle>
          <LogList entries={log} timeZone={event.timezone} config={criticality} />
        </aside>
      </div>
    </div>
  );
}
