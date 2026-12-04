import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Logo } from "@/components/brand";
import { getBrief, getBriefDocuments, getCurrentUser, getEventSheet, getEventTemplate, getExportLogos, getMyEvent } from "@/lib/data";
import { parseLogoKeys } from "@mando/core/brief-export";
import {
  clientTimeSentence,
  createdStamp,
  mapLinks,
  referenceKind,
  referenceNumber,
  SOCIAL_NETWORKS,
  socialLabel,
  socialUrl,
  staticMapTiles,
} from "@mando/core/event-sheet";
import { formatDate, formatTime, zoneLabel } from "@mando/core/time";
import { CustomLogo, PrintBar } from "./print-bar";
import { BriefText } from "@/components/operacion/brief-text";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  if (!UUID.test(id)) return { title: "Brief" };
  const user = await getCurrentUser();
  const event = await getMyEvent(id, user.id);
  const sheet = event ? await getEventSheet(id) : null;
  // El nombre del PDF sale del título de la página.
  return { title: event ? `Brief ${event.name}${sheet?.serviceCode ? ` ${sheet.serviceCode}` : ""}` : "Brief" };
}

/**
 * Brief en PDF con logo de MANDO (decisión 126): todo en una hoja para mandar o imprimir.
 * Desde «Exportar» (decisión 135) llegan los logos elegidos (?logos=org,marca:…), si hay uno adjuntado (?propio=1)
 * y si la hoja se guarda sola como PDF o JPG (?auto=pdf|jpg).
 */
export default async function BriefPrintPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ logos?: string; propio?: string; auto?: string }>;
}) {
  const { id } = await params;
  const query = await searchParams;
  if (!UUID.test(id)) notFound();
  const user = await getCurrentUser();
  const event = await getMyEvent(id, user.id);
  if (!event) notFound();
  if (event.role !== "backend") redirect(`/eventos/${id}`);

  const [sheet, brief, documents, { template }, available] = await Promise.all([
    getEventSheet(id),
    getBrief(id, user.id),
    getBriefDocuments(id).catch(() => []),
    getEventTemplate(id),
    getExportLogos(id, user.id),
  ]);
  // Sin elección (enlace antiguo), va el logo de la productora como antes.
  const keys = query.logos === undefined ? ["org"] : parseLogoKeys(query.logos);
  const logos = keys.map((k) => available.find((l) => l.key === k)).filter((l) => l !== undefined);
  const auto = query.auto === "pdf" || query.auto === "jpg" ? query.auto : null;
  const links = mapLinks({ address: sheet.address, point: sheet.point });
  const map = sheet.point ? staticMapTiles(sheet.point) : null;
  const refs = documents
    .map((d) => ({ ...d, n: referenceNumber(d.name), kind: referenceKind(d.path) }))
    .filter((d) => d.n !== null)
    .sort((a, b) => (a.n ?? 0) - (b.n ?? 0));
  const others = documents.filter((d) => referenceNumber(d.name) === null);
  const socials = SOCIAL_NETWORKS.filter((n) => sheet.social[n.clave]);
  const keyLabel = template?.hora_clave ?? "Inicio del evento";

  const rows: [string, React.ReactNode][] = [
    ["Evento", <strong key="n">{event.name}</strong>],
    ["Tipo", event.eventType],
    ["Cliente", event.clientName],
    [
      keyLabel,
      event.startsAt ? (
        <span key="h">
          {formatDate(event.startsAt, event.timezone)} · {formatTime(event.startsAt, event.timezone)} (hora de {zoneLabel(event.timezone)})
          {sheet.clientTimezone && <span className="hoja-nota">{clientTimeSentence(event.startsAt, event.timezone, sheet.clientTimezone)}</span>}
        </span>
      ) : (
        "Por definir"
      ),
    ],
    ["Lugar", event.venueName],
    ["Dirección", sheet.address],
    [
      "Cuentas oficiales",
      socials.length ? (
        <span key="s" className="hoja-redes">
          {socials.map((n) => (
            <a key={n.clave} href={socialUrl(n.clave, sheet.social[n.clave]!)}>
              {n.nombre}: {socialLabel(n.clave, sheet.social[n.clave]!)}
            </a>
          ))}
        </span>
      ) : null,
    ],
  ];

  return (
    <div className="hoja-fondo">
      <PrintBar backHref={`/panel/${id}`} auto={auto} />
      <article className="hoja">
        <header className="hoja-cabecera">
          <div className="flex min-w-0 items-center gap-4">
            <Logo variant="claro" className="h-12 w-auto" />
            {(logos.length > 0 || query.propio === "1") && (
              <div className="hoja-logos">
                {logos.map((l) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img key={l.key} src={l.url} alt={l.label} />
                ))}
                {query.propio === "1" && <CustomLogo eventId={id} />}
              </div>
            )}
          </div>
          <div className="hoja-codigo">
            <span>Brief del evento</span>
            <strong>{sheet.serviceCode ?? "Sin código interno"}</strong>
            {sheet.createdAt && <span>Creado: {createdStamp(sheet.createdAt)}</span>}
            {brief && <span>Versión del brief: {brief.version}</span>}
          </div>
        </header>

        <h1 className="hoja-titulo">{event.name}</h1>

        <dl className="hoja-datos">
          {rows
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
        </dl>

        {(map || links) && (
          <section className="hoja-seccion">
            <h2>Ubicación</h2>
            {map && sheet.point && (
              <div className="hoja-mapa" style={{ width: "100%", aspectRatio: `${map.width} / ${map.height}` }}>
                <div style={{ position: "absolute", inset: 0, overflow: "hidden" }}>
                  <div style={{ position: "absolute", left: "50%", top: "50%", width: map.width, height: map.height, transform: "translate(-50%, -50%)" }}>
                    {map.tiles.map((t) => (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img key={t.url} src={t.url} alt="" width={256} height={256} style={{ position: "absolute", left: t.left, top: t.top, maxWidth: "none" }} />
                    ))}
                    <span className="hoja-mapa-pin" style={{ left: map.width / 2, top: map.height / 2 }} aria-hidden />
                  </div>
                </div>
                <span className="hoja-mapa-credito">© OpenStreetMap</span>
              </div>
            )}
            {links && (
              <p className="hoja-enlaces">
                {sheet.point && (
                  <span>
                    Coordenadas: {sheet.point.lat}, {sheet.point.lng}
                  </span>
                )}
                <a href={links.google}>Abrir en Google Maps</a>
                <a href={links.waze}>Abrir en Waze</a>
              </p>
            )}
          </section>
        )}

        {brief ? (
          <>
            {(brief.synopsis || brief.objective || brief.attendees) && (
              <section className="hoja-seccion">
                <h2>En corto</h2>
                {brief.synopsis && <p className="hoja-sinopsis">{brief.synopsis}</p>}
                {brief.objective && (
                  <p>
                    <strong>Objetivo:</strong> {brief.objective}
                  </p>
                )}
                {brief.attendees && (
                  <p>
                    <strong>Público y aforo:</strong> {brief.attendees}
                  </p>
                )}
              </section>
            )}
            <section className="hoja-seccion">
              <h2>Brief</h2>
              <BriefText text={brief.summary} />
            </section>
          </>
        ) : (
          <section className="hoja-seccion">
            <h2>Brief</h2>
            <p>Este evento todavía no tiene brief.</p>
          </section>
        )}

        {refs.length > 0 && (
          <section className="hoja-seccion">
            <h2>Referencias</h2>
            <ol className="hoja-refs">
              {refs.map((r) => (
                <li key={r.id}>
                  {r.kind === "imagen" && r.url && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={r.url} alt={r.name} />
                  )}
                  <p>
                    <strong>{r.name}</strong>
                    {r.kind === "audio" ? " (audio)" : ""}
                  </p>
                  {r.note && <p className="hoja-nota">{r.note}</p>}
                </li>
              ))}
            </ol>
          </section>
        )}

        {others.length > 0 && (
          <section className="hoja-seccion">
            <h2>Documentos complementarios</h2>
            <ul>
              {others.map((d) => (
                <li key={d.id}>{d.name}</li>
              ))}
            </ul>
          </section>
        )}

        <footer className="hoja-pie">
          MANDO · Event Control · {sheet.serviceCode ?? event.name} · Generado el {formatDate(new Date().toISOString(), "America/Lima")}
        </footer>
      </article>
    </div>
  );
}
