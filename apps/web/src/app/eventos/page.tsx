import type { Metadata } from "next";
import Link from "next/link";
import { AppHeader } from "@/components/brand";
import { EventStatusText, RolePill } from "@/components/pills";
import { getAdminOrgs, getCampaignTags, getCardBrands, getCurrentUser, getMyEvents, getMyLook, getMyOrgBrand, type CampaignTag } from "@/lib/data";
import { ModoSync } from "@/components/perfil/modo-sync";
import { AcceptRole } from "@/components/accept-role";
import { ROLE_DESCRIPTION, ROLE_LABEL } from "@mando/core/labels";
import { formatEventRange, zoneLabel } from "@mando/core/time";
import type { MyEvent } from "@mando/core/data";
import { EventOptions } from "@/components/eventos/opciones";
import { TrashList } from "@/components/eventos/papelera";

export const metadata: Metadata = { title: "Mis eventos" };

export default async function MyEventsPage() {
  const user = await getCurrentUser();
  const events = await getMyEvents(user.id);
  const [orgs, brand, cardBrands, look, campaignOf] = await Promise.all([
    getAdminOrgs(user.id),
    getMyOrgBrand(user.id),
    getCardBrands(events.map((e) => e.id)),
    getMyLook(user.id),
    getCampaignTags(events.map((e) => e.id)),
  ]);
  const canCreate = orgs.length > 0;
  // Decisión 100: la papelera no aparece en la lista; lo oculto va aparte, plegado. El orden es mi prioridad.
  const visible = events.filter((e) => !e.archivedAt && !e.hiddenAt);
  const hidden = events.filter((e) => !e.archivedAt && e.hiddenAt);
  const trash = events.filter((e) => e.archivedAt && e.role === "backend");
  // Decisión 131: las campañas con varias fechas, arriba, para abrir su calendario.
  const campaigns = new Map<string, { tag: CampaignTag; count: number }>();
  for (const e of events.filter((x) => !x.archivedAt)) {
    const tag = campaignOf[e.id];
    if (tag) campaigns.set(tag.id, { tag, count: (campaigns.get(tag.id)?.count ?? 0) + 1 });
  }

  return (
    <>
      <AppHeader userName={user.fullName} brand={brand} face={look.faceUrl} />
      <ModoSync mode={look.mode} />
      <main className="mx-auto max-w-3xl px-4 py-6">
        <h1 className="font-display text-[32px] font-bold leading-none">Mis eventos</h1>
        <p className="mt-2 text-base text-ink-muted">Hola, {user.fullName}. Elige el evento que vas a controlar.</p>
        {canCreate && (
          <Link
            href="/panel"
            className="mt-4 inline-flex min-h-12 items-center rounded-full bg-gold-500 px-5 text-sm text-navy-950"
          >
            Ir al panel: crear eventos e invitar
          </Link>
        )}

        {campaigns.size > 0 && (
          <section aria-label="Campañas" className="mt-6">
            <p className="bloque-titulo">Campañas</p>
            <ul className="mt-2 grid gap-2 sm:grid-cols-2">
              {Array.from(campaigns.values()).map(({ tag, count }) => (
                <li key={tag.id}>
                  <Link href={`/campanas/${tag.id}`} className="campana-tarjeta">
                    <span className="block font-display text-lg font-semibold leading-snug">{tag.name}</span>
                    <span className="block text-sm text-ink-muted">
                      {count} {count === 1 ? "fecha" : "fechas"} · ver el calendario
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {events.length === 0 ? (
          <div className="mt-6 rounded-card border border-line bg-surface-100 p-5">
            <p className="font-medium">Todavía no tienes eventos.</p>
            <p className="mt-1 text-sm text-ink-muted">
              Cuando el productor general te invite a un evento, aparecerá aquí.
            </p>
          </div>
        ) : (
          <ul className="mt-6 space-y-3">
            {visible.map((event) => (
              <EventCard key={event.id} event={event} client={cardBrands[event.id] ?? null} campaign={campaignOf[event.id] ?? null} />
            ))}
          </ul>
        )}
        {events.length > 0 && visible.length === 0 && (
          <p className="mt-6 text-sm text-ink-muted">Ocultaste todos tus eventos. Los tienes abajo, en «Ocultos».</p>
        )}

        {hidden.length > 0 && (
          <details className="mt-8">
            <summary className="min-h-11 cursor-pointer font-mono text-sm uppercase tracking-[0.14em] text-ink-muted">
              Ocultos ({hidden.length})
            </summary>
            <ul className="mt-3 space-y-3 opacity-80">
              {hidden.map((event) => (
                <EventCard key={event.id} event={event} client={cardBrands[event.id] ?? null} campaign={campaignOf[event.id] ?? null} />
              ))}
            </ul>
          </details>
        )}

        {trash.length > 0 && (
          <details className="mt-8">
            <summary className="min-h-11 cursor-pointer font-mono text-sm uppercase tracking-[0.14em] text-ink-muted">
              Papelera ({trash.length})
            </summary>
            <TrashList
              items={trash.map((event) => ({
                id: event.id,
                name: event.name,
                reason: ARCHIVE_REASON[event.archivedReason ?? ""] ?? event.archivedReason ?? "Sin motivo",
              }))}
            />
          </details>
        )}
      </main>
    </>
  );
}


const BLOCK_REASON: Record<string, string> = { crisis: "por crisis", actualizacion: "por actualización" };
const ARCHIVE_REASON: Record<string, string> = {
  crisis: "Crisis",
  actualizacion: "Actualización",
  cancelado: "Cancelado",
  duplicado: "Duplicado",
  prueba: "Era de prueba",
};
const PRIORITY_LABEL: Record<number, string> = { 1: "Prioridad alta", 3: "Prioridad baja" };

function EventCard({
  event,
  client: brand,
  campaign,
}: {
  event: MyEvent;
  client: { name: string; logoUrl: string | null } | null;
  campaign: CampaignTag | null;
}) {
  // Marca del cliente (Entel, Movistar…): abajo a la derecha de la tarjeta (decisión 95).
  // Sin marca cargada, va el nombre del cliente del evento.
  const client = brand ?? (event.clientName ? { name: event.clientName, logoUrl: null } : null);
  const clientMark = client ? <ClientMark name={client.name} logoUrl={client.logoUrl} /> : null;
  // «vie, 20 nov. 2026 · 10:00 – 20:00»: la fecha va en blanco con luz y las horas en naranja neón.
  const when = formatEventRange(event.startsAt, event.endsAt, event.timezone).split(" · ");
  const isBackend = event.role === "backend";
  const blocked = Boolean(event.blockedAt);
  const options = (
    <EventOptions
      eventId={event.id}
      eventName={event.name}
      priority={event.priority}
      hidden={Boolean(event.hiddenAt)}
      isBackend={isBackend}
      blockedReason={event.blockedReason}
    />
  );
  const body = (
    <>
      {blocked && (
        <div className="-mx-4 -mt-4 mb-3 bg-critical px-4 py-2 text-white">
          <p className="font-display text-sm font-bold uppercase tracking-wide">
            Bloqueado {BLOCK_REASON[event.blockedReason ?? ""] ?? ""}
          </p>
          {event.blockedNote && <p className="text-sm">{event.blockedNote}</p>}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <EventStatusText phase={event.phase} />
        <span className="flex items-center gap-2">
          {PRIORITY_LABEL[event.priority] && (
            <span className={`senal font-mono text-xs uppercase tracking-[0.12em] ${event.priority === 1 ? "text-gold-500" : "text-ink-muted"}`}>
              {PRIORITY_LABEL[event.priority]}
            </span>
          )}
          <RolePill role={event.role} />
        </span>
      </div>
      {event.role !== "viewer" && (
        <p className="mt-3 font-mono text-xs uppercase tracking-[0.14em] text-ink-muted">{event.acceptedAt ? "Tu cargo" : "Te convocaron como"}</p>
      )}
      {event.role !== "viewer" && (
        <p className="font-display text-xl font-bold uppercase tracking-wide text-gold-500">{event.title ?? ROLE_LABEL[event.role]}</p>
      )}
      {campaign && <p className="mt-2 font-mono text-xs uppercase tracking-[0.14em] text-gold-500">Campaña · {campaign.name}</p>}
      <h2 className="mt-2 font-display text-lg font-semibold leading-snug">{event.name}</h2>
      {event.phase === "planificacion" && event.phaseMissing && event.role !== "viewer" && (
        <p className="mt-1 line-clamp-2 text-xs text-ink-muted">Falta · {event.phaseMissing}</p>
      )}
      <p className="mt-2 font-mono text-base font-medium">
        {when.length > 1 ? (
          <>
            <span className="luz-blanca">{when[0]}</span> <span className="luz-naranja">· {when.slice(1).join(" · ")}</span>
          </>
        ) : (
          <span className="luz-blanca">{when[0]}</span>
        )}
        <span className="block text-sm font-normal text-ink-muted">hora de {zoneLabel(event.timezone)}</span>
      </p>
      <p className="mt-1 text-sm text-ink-muted">{[event.venueName, event.clientName].filter(Boolean).join(" · ")}</p>
    </>
  );
  // Quien todavía no acepta su cargo no entra: primero «Acepto» (decisión 40). El cliente no tiene cargo que aceptar.
  if (event.role !== "viewer" && !event.acceptedAt) {
    return (
      <li className="rounded-card bg-surface-100 p-4">
        {body}
        {!blocked && <AcceptRole eventId={event.id} />}
        {clientMark && <div className="mt-3 flex justify-end">{clientMark}</div>}
        {options}
      </li>
    );
  }
  // Bloqueado: solo el productor general entra (decisión 100).
  if (blocked && !isBackend) {
    return (
      <li>
        <div className="block rounded-card bg-surface-100 p-4 opacity-90">
          {body}
          <div className="mt-3 flex items-end justify-between gap-3 border-t border-line pt-3">
            <p className="min-w-0 text-xs text-ink-muted">El productor general lo bloqueó. Podrás entrar cuando lo desbloquee.</p>
            {clientMark}
          </div>
        </div>
        {options}
      </li>
    );
  }
  return (
    <li>
      <Link href={event.welcomedAt ? `/eventos/${event.id}` : `/bienvenida/${event.id}`} className="block rounded-card bg-surface-100 p-4">
        {body}
        <div className="mt-3 flex items-end justify-between gap-3 border-t border-line pt-3">
          <p className="min-w-0 text-xs text-ink-muted">{ROLE_DESCRIPTION[event.role]}</p>
          {clientMark}
        </div>
      </Link>
      {options}
    </li>
  );
}

/** Logo de la marca del cliente en su placa blanca; sin logo, su nombre en una señal. */
function ClientMark({ name, logoUrl }: { name: string; logoUrl: string | null }) {
  return (
    <span className="shrink-0" title={`Evento de ${name}`}>
      {logoUrl ? (
        // Logo subido por el backend al cubo privado; el enlace firmado cambia cada hora.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logoUrl} alt={`Evento de ${name}`} className="h-12 w-auto max-w-[140px] rounded-md bg-white object-contain px-2 py-1 sm:h-14 sm:max-w-[170px]" />
      ) : (
        <span className="inline-flex h-10 items-center border border-line px-3 font-display text-sm font-bold uppercase tracking-wide text-ink">{name}</span>
      )}
    </span>
  );
}
