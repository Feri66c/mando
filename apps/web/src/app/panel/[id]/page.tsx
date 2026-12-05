import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { revokeInvitation } from "@/app/actions/panel";
import { Eyebrow, LevelBadge, PanelShell, PieceChain, TierMeter } from "@/components/panel/kit";
import { Card, Empty, buttonGhost, buttonPrimary, buttonSecondary } from "@/components/operacion/ui";
import { getAreas, getBrief, getBriefDocuments, getBriefDoubts, getCampaignTags, getCurrentUser, getEventLook, getEventSheet, getEventZone, getExportLogos, getMyLook, getMyOrgBrand, getEventTemplate, getFaces, getMyEvent, getPendingInvitations, getPrintSettings, getTeam } from "@/lib/data";
import { Cara } from "@/components/perfil/cara";
import { PhotoUpload } from "@/components/perfil/editar";
import { SUGGESTED_AREAS } from "@mando/core/command";
import { DEFAULT_CARGOS, LEVEL_LABEL, TIERS, invitationMessage, type TierKey } from "@mando/core/event-types";
import { formatDate, formatTime } from "@mando/core/time";
import { BriefForm, DoubtAnswer } from "./brief-panel";
import { SheetForm } from "./ficha-panel";
import { LookForm } from "@/components/panel/look";
import { PrintablesForm } from "./imprimir-panel";
import { clientTime } from "@mando/core/event-sheet";
import { normalizeZoneSheet } from "@mando/core/zone-sheet";
import { CopyButton, InviteForm, SendInviteButton } from "./invite-form";
import { canSendMail } from "@/lib/mail";

export const metadata: Metadata = { title: "Equipo del evento" };
// La IA procesa el brief, busca en internet y arma el Excel: puede tardar unos minutos.
export const maxDuration = 300;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Equipo del evento: jerarquía, invitaciones pendientes y el formulario para invitar. */
export default async function EventTeamPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ creado?: string; ficha?: string; refs?: string }>;
}) {
  const { id } = await params;
  const { creado, ficha, refs } = await searchParams;
  if (!UUID.test(id)) notFound();
  const user = await getCurrentUser();
  const event = await getMyEvent(id, user.id);
  if (!event) notFound();
  if (event.role !== "backend") redirect(`/eventos/${id}`); // solo el productor general arma el equipo

  const [areas, { template }, team, invitations, brief, doubts, briefDocuments, headerList, sheet, print, campaignOf, zoneRow, look] = await Promise.all([
    getAreas(id).catch(() => []),
    getEventTemplate(id),
    getTeam(id),
    getPendingInvitations(id),
    getBrief(id, user.id),
    getBriefDoubts(id),
    getBriefDocuments(id).catch(() => []),
    headers(),
    getEventSheet(id),
    getPrintSettings(id).catch(() => ({ modules: [] as string[], printable: [] as string[] })),
    getCampaignTags([id]),
    getEventZone(id).catch(() => ({ installed: false, sheet: null, savedAt: null })),
    getEventLook(id),
  ]);
  const campaign = campaignOf[id] ?? null;
  const forClient = event.startsAt && sheet.clientTimezone ? clientTime(event.startsAt, event.timezone, sheet.clientTimezone) : null;
  const faces = await getFaces(team.map((m) => m.profileId));
  const cargos = template?.cargos ?? [...DEFAULT_CARGOS];
  const host = headerList.get("x-forwarded-host") ?? headerList.get("host") ?? "";
  const proto = headerList.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  const mailReady = canSendMail();
  const linkFor = (email: string) => `${proto}://${host}/ingresar?correo=${encodeURIComponent(email)}`;

  return (
    <PanelShell userName={user.fullName} brand={await getMyOrgBrand(user.id)} face={(await getMyLook(user.id)).faceUrl}>
      <Link href="/panel" className="text-sm text-ink-muted hover:text-ink">
        ← Panel
      </Link>

      {creado && (
        <p role="status" className="mt-4 bg-gold-500/15 px-4 py-3 text-sm">
          Evento creado con {template?.piezas.length ?? 0} piezas{sheet.serviceCode ? ` · código ${sheet.serviceCode}` : ""}. Ahora invita a tu equipo y al cliente.
        </p>
      )}
      {ficha === "pendiente" && (
        <p role="status" className="ambar mt-3 text-sm">
          El evento se creó, pero su ficha (dirección, hora del cliente y redes) no se guardó. Complétala abajo, en «Ficha del evento».
        </p>
      )}
      {refs === "incompletas" && (
        <p role="status" className="ambar mt-3 text-sm">
          Algunas referencias no se subieron. Vuelve a subirlas en el brief, con «Imágenes de referencia» o «Audios de referencia».
        </p>
      )}

      <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <Eyebrow>
            {event.eventType ?? "Evento"}
            {event.clientName ? ` · ${event.clientName}` : ""}
          </Eyebrow>
          {campaign && (
            <Link href={`/campanas/${campaign.id}`} className="mt-2 inline-block font-mono text-xs uppercase tracking-[0.14em] text-gold-500 underline-offset-4 hover:underline">
              Campaña · {campaign.name} · ver todas las fechas
            </Link>
          )}
          <h1 className="mt-2 font-display text-3xl font-semibold leading-tight">{event.name}</h1>
          {event.startsAt && (
            <p className="mt-2 font-mono text-sm text-ink-muted">
              {template?.hora_clave ?? "Inicio"}: {formatDate(event.startsAt, event.timezone)} · {formatTime(event.startsAt, event.timezone)}
              {forClient && (
                <span className="block text-ice-300">
                  Cliente en {forClient.place}: {forClient.time}
                  {forClient.dayShift ? ` del ${forClient.day}` : ""} ({forClient.diffText})
                </span>
              )}
            </p>
          )}
          {sheet.serviceCode && <p className="mt-1 font-mono text-xs uppercase tracking-[0.14em] text-ink-muted">{sheet.serviceCode}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {event.tier && <TierMeter tier={event.tier} label={`Tamaño ${TIERS[event.tier as TierKey]?.nombre ?? event.tier}`} />}
          <Link href={`/cliente/${id}`} className={`${buttonPrimary} boton-vivo`}>
            Ver como cliente
          </Link>
          <Link href={`/panel/${id}/brief`} className={`${buttonSecondary} boton-vivo`}>
            Brief en PDF · Imprimir
          </Link>
          <Link href={`/eventos/${id}`} className={buttonSecondary}>
            Abrir el evento
          </Link>
        </div>
      </div>

      {template && (
        <section className="mt-8">
          <h2 className="mb-3 font-display text-lg font-semibold">Piezas del evento</h2>
          <PieceChain pieces={template.piezas} />
        </section>
      )}

      <section className="mt-10">
        <h2 className="mb-1 font-display text-lg font-semibold">Ficha del evento</h2>
        <p className="mb-3 text-sm text-ink-muted">
          Código interno, dirección con su mapa, la hora del cliente y las cuentas oficiales. Todo sale en el brief en PDF.
        </p>
        <Card>
          <SheetForm eventId={id} sheet={sheet} keyIso={event.startsAt} eventZone={event.timezone} venue={event.venueName} zone={normalizeZoneSheet(zoneRow.sheet)} />
        </Card>
      </section>

      <section className="mt-10">
        <h2 className="mb-1 font-display text-lg font-semibold">Color y portada del evento</h2>
        <p className="mb-3 text-sm text-ink-muted">Dale al evento su propio look: un color de la cartilla y, si quieres, una foto o el logo de la marca en la cabecera.</p>
        <Card>
          <LookForm eventId={id} eventName={event.name} accent={look.accent.clave} coverUrl={look.coverUrl} installed={look.installed} />
        </Card>
      </section>

      {print.modules.length > 0 && (
        <section className="mt-10">
          <h2 className="mb-1 font-display text-lg font-semibold">Qué se imprime</h2>
          <p className="mb-3 text-sm text-ink-muted">
            Tú decides antes de dar el mando quién se lleva qué. «Privado»: solo tú lo imprimes o exportas. «Imprime»: quien lo vea en su
            pantalla tiene el botón de imprimir. Sin «Presupuesto desglosado» en «Imprime», nadie más imprime los montos.
          </p>
          <Card>
            <PrintablesForm key={print.printable.join(",")} eventId={id} modules={print.modules} printable={print.printable} />
          </Card>
        </section>
      )}

      <section id="brief" className="mt-10 scroll-mt-20">
        <h2 className="mb-1 font-display text-lg font-semibold">Brief del evento</h2>
        <p className="mb-3 text-sm text-ink-muted">
          Es lo primero que lee cada persona del equipo después de aceptar su cargo. Sin confirmar que está enterada, no toma el mando.
        </p>
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <BriefForm eventId={id} brief={brief} documents={briefDocuments} logos={await getExportLogos(id, user.id)} />
          </Card>
          <div>
            <h3 className="mb-2 font-mono text-xs uppercase tracking-[0.14em] text-ink-muted">
              Dudas del equipo · {doubts.filter((d) => d.status === "open").length} por responder
            </h3>
            {doubts.length === 0 ? (
              <Empty>Nadie dejó dudas sobre el brief.</Empty>
            ) : (
              <ul className="space-y-2">
                {doubts.map((d) => (
                  <li key={d.id}>
                    <Card className={d.status === "open" ? "border border-gold-500/60" : ""}>
                      <p className="font-mono text-xs uppercase tracking-wider text-ink-muted">
                        {d.who} · {d.status === "open" ? "Espera tu respuesta" : "Respondida"}
                      </p>
                      <p className="mt-1 text-lg font-medium">«{d.question}»</p>
                      {d.status === "open" ? <DoubtAnswer doubt={d} /> : <p className="mt-2 text-sm text-ink-muted">Respondiste: {d.answer}</p>}
                    </Card>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      <div className="mt-10 grid gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <section>
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-display text-lg font-semibold">Equipo con el mando activo</h2>
              <span className="flex flex-wrap gap-x-4 gap-y-1">
                <Link href={`/eventos/${id}/mando`} className="text-sm font-medium underline underline-offset-4">
                  Ver la cadena de mando
                </Link>
                <Link href={`/cliente/${id}`} className="text-sm font-semibold underline underline-offset-4">
                  Ver como cliente
                </Link>
              </span>
            </div>
            <ul className="space-y-2" aria-label="Equipo">
              {team.map((m) => (
                <li
                  key={m.profileId}
                  className="flex items-center gap-3 bg-surface-100 p-3"
                  style={{ marginLeft: m.level ? `${(m.level - 1) * 16}px` : 0 }}
                >
                  <LevelBadge level={m.level} />
                  <Cara url={faces[m.profileId]} name={m.fullName} size={48} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-display font-semibold">{m.fullName}</p>
                    <p className="text-sm text-ink-muted">
                      {m.title ?? (m.level ? LEVEL_LABEL[m.level] : "Cliente")}
                      {m.level ? ` · Nivel ${m.level}` : " · Solo mira"}
                    </p>
                    {m.role !== "viewer" && (
                      <PhotoUpload profileId={m.profileId} label={faces[m.profileId] ? "Cambiar foto" : "Subir su foto"} compact />
                    )}
                  </div>
                  <span className="shrink-0 font-mono text-xs uppercase tracking-wider text-ink-muted">
                    {m.welcomedAt ? "Activo" : "Sin entrar"}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section className="mt-8">
            <h2 className="mb-3 font-display text-lg font-semibold">Invitaciones por activar</h2>
            {invitations.length === 0 ? (
              <Empty>No hay invitaciones pendientes.</Empty>
            ) : (
              <ul className="space-y-2" aria-label="Invitaciones pendientes">
                {invitations.map((inv) => {
                  const message = invitationMessage({
                    name: inv.fullName,
                    inviter: user.fullName,
                    eventName: event.name,
                    cargo: inv.title,
                    link: linkFor(inv.email),
                  });
                  return (
                    <li key={inv.id}>
                      <Card>
                        <div className="flex items-center gap-3">
                          <LevelBadge level={inv.level} />
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-display font-semibold">{inv.fullName}</p>
                            <p className="truncate text-sm text-ink-muted">
                              {inv.title} · {inv.email}
                            </p>
                          </div>
                        </div>
                        <p className="mt-3 bg-surface-000 p-3 text-sm text-ink-muted">{message}</p>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <CopyButton text={message} />
                          <a
                            href={`https://wa.me/?text=${encodeURIComponent(message)}`}
                            target="_blank"
                            rel="noreferrer"
                            className={buttonGhost}
                          >
                            Enviar por WhatsApp
                          </a>
                          <SendInviteButton
                            invitationId={inv.id}
                            direct={mailReady}
                            mailto={`mailto:${inv.email}?subject=${encodeURIComponent(`Te invitaron a ${event.name} en MANDO`)}&body=${encodeURIComponent(message)}`}
                          />
                          <form action={revokeInvitation} className="ml-auto">
                            <input type="hidden" name="invitacion" value={inv.id} />
                            <button type="submit" className="min-h-11 px-3 text-sm font-medium text-ink-muted underline-offset-4 hover:underline">
                              Retirar
                            </button>
                          </form>
                        </div>
                      </Card>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        <section className="min-w-0">
          <h2 className="mb-3 font-display text-lg font-semibold">Invita a alguien</h2>
          <Card>
            <InviteForm
              eventId={id}
              areas={[...new Set([...areas.map((a) => a.name), ...SUGGESTED_AREAS])]}
              team={team.filter((m) => m.role !== "viewer").map((m) => ({ profileId: m.profileId, fullName: m.fullName, title: m.title }))}
              cargos={cargos.map((c) => ({ cargo: c.cargo, nivel: c.nivel, descripcion: c.nivel ? (LEVEL_LABEL[c.nivel] === c.cargo ? `Nivel ${c.nivel}` : `Nivel ${c.nivel} · ${LEVEL_LABEL[c.nivel]}`) : "Solo mira en vivo" }))}
            />
          </Card>
          <p className="mt-3 text-sm text-ink-muted">
            La persona entra con su correo y un código de 6 dígitos que MANDO le manda en ese momento. Solo funciona para
            correos invitados.
          </p>
        </section>
      </div>
    </PanelShell>
  );
}
