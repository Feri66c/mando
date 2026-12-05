import Link from "next/link";
import { Logo } from "@/components/brand";
import "./cliente.css";
import { Cuenta, VitrinaViva } from "./vivo";
import { PedirBarra } from "./pedir";
import { VistaPreviaBarra } from "./backend";
import {
  REQUEST_STATUS_LABEL,
  buildBoard,
  clientHeadline,
  overallPercent,
  type BoardLight,
  type ClientPhoto,
  type ClientView,
} from "@mando/core/client-view";
import type { EventBrand } from "@mando/core/data";
import { NOTICE_LABEL } from "@mando/core/data";
import { formatEventRange, formatDay, formatTime } from "@mando/core/time";

/** Nomenclatura del cliente: corta, en mayúsculas, como etiquetas que laten. */
type Luz = BoardLight | "pedido";
const PILL: Record<Luz, string> = { hielo: "TE TOCA", pedido: "LO VEMOS", naranja: "AJUSTANDO", ambar: "TRABAJANDO", verde: "LISTO" };
const ORDER: Luz[] = ["hielo", "pedido", "naranja", "ambar", "verde"];
/** Lo que el cliente pidió no le «toca» a él: va con su propia luz. */
const luzDe = (c: { id: string; light: BoardLight }): Luz => (c.id.startsWith("r-") ? "pedido" : c.light);

/** De qué está hecho MANDO: lo que el cliente gana sin llamar a nadie. */
const HECHOS = [
  { i: "◉", t: "En vivo", d: "Cada avance llega solo, minuto a minuto." },
  { i: "⏱", t: "Hora del servidor", d: "Nada se edita: la bitácora queda sellada." },
  { i: "▣", t: "Evidencia con huella", d: "Fotos y videos con fecha, hora y firma digital." },
  { i: "⚡", t: "Alertas al instante", d: "Lo que pides le llega al equipo en segundos." },
];

/** La vitrina del cliente (decisión 147). Solo dibuja: los datos llegan de la página. */
export function Vitrina({ id, view, brands, accent, coverUrl }: { id: string; view: ClientView; brands: EventBrand[]; accent: string; coverUrl: string | null }) {
  const look = { accent: { color: accent }, coverUrl };
  const tz = view.event.timezone;
  const board = buildBoard(view);
  const pct = overallPercent(view);
  const headline = clientHeadline({ ...view, event: { ...view.event, headline: null } });
  const shownHeadline = view.event.headline ?? headline;
  const logos = [...brands.filter((b) => b.kind === "cliente"), ...brands.filter((b) => b.kind !== "cliente")];
  const approvals = view.planning.find((p) => p.key === "aprobaciones");
  const budget = view.planning.find((p) => p.key === "presupuesto");
  const before = view.photos.find((p) => p.stage === "antes");
  const after = view.photos.find((p) => p.stage === "despues");
  const gallery = view.photos.filter((p) => p.url && p !== before && p !== after);
  const closed = view.event.status === "closed";
  const base = `/eventos/${id}`;

  // La bitácora del cliente: lo que el productor general eligió más los avisos, todo junto por hora.
  const feed = [
    ...view.log.map((l) => ({ key: `l${l.id}`, at: l.at, tipo: "log" as const, label: null as string | null, text: l.text })),
    ...view.notices.map((n) => ({ key: `n${n.id}`, at: n.at, tipo: n.kind, label: NOTICE_LABEL[n.kind], text: n.body })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  const done = board.filter((c) => c.column === "cumplido").length;

  return (
    <div className="vitrina vivo-b pb-36" style={{ "--acento": look.accent.color } as React.CSSProperties}>
      <div className="aurora" aria-hidden>
        <i />
        <i />
        <i />
      </div>
      <h1 className="sr-only">{view.event.name}: tu mando</h1>
      <VitrinaViva eventId={id} />

      <header className="vitrina-hero">
        <div className="fondo" aria-hidden>
          {/* Portada del evento: enlace firmado del cubo privado. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {look.coverUrl && <img src={look.coverUrl} alt="" />}
        </div>
        <div className="mx-auto w-full max-w-2xl">
          <div className="flex items-center justify-between gap-3">
            <Link href={view.preview ? `/panel/${id}` : "/eventos"} className="font-mono text-xs uppercase tracking-[0.16em] text-ink-muted">
              ← {view.preview ? "Volver al panel" : "Mis eventos"}
            </Link>
            <span className="font-mono text-xs uppercase tracking-[0.16em] text-ink-muted">Mando Cliente</span>
          </div>
          <div className="mando-sello" aria-label="MANDO · Event Control">
            {logos.length > 0 && (
              <>
                <ul aria-label="Marcas" className="cliente-marcas">
                  {logos.slice(0, 3).map((b) => (
                    <li key={b.id} title={b.name}>
                      {b.logoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={b.logoUrl} alt={b.name} className="cliente-marca-logo" />
                      ) : (
                        <span className="cliente-marca-nombre">{b.name}</span>
                      )}
                    </li>
                  ))}
                </ul>
                <p className="cliente-con" aria-hidden>
                  <i /> con <i />
                </p>
              </>
            )}
            <span className="mando-halo" aria-hidden />
            <Logo variant="oscuro" className="mando-sello-logo" />
            <p className="mando-sello-lema">
              <span className="punto-vivo" aria-hidden /> Tu evento, en vivo
            </p>
          </div>
          <p className="vitrina-kicker mt-6">{formatEventRange(view.event.startsAt, view.event.endsAt, tz)}</p>
          <p className="vitrina-titulo mt-2">{view.event.name}</p>
          <div className="pulso-hero mt-5">
            <p className="pulso-etiqueta">
              Faltan
            </p>
            <Cuenta startsAt={view.event.startsAt} status={view.event.status} />
            <p className="mt-3 text-lg leading-snug">{shownHeadline}</p>
            <div className="mt-4 flex items-center gap-3">
              <div className="pulso-avance flex-1" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Avance">
                <span style={{ width: `${Math.max(pct, 3)}%` }} />
              </div>
              <span className="font-mono text-base font-semibold tabular-nums">{pct}%</span>
            </div>
          </div>
        </div>
      </header>

      {view.preview && <VistaPreviaBarra eventId={id} headline={view.event.headline} auto={headline} />}

      <main className="mx-auto max-w-2xl px-5">
        {!closed && approvals && !approvals.ready && (
          <Link href={`${base}/aprobaciones`} className="tarjeta aparece pulso-toca mt-5 flex items-center justify-between gap-3">
            <span>
              <span className="block text-lg font-semibold">Tienes elementos por aprobar</span>
              <span className="text-[15px] text-ink-muted">
                {approvals.done} de {Math.max(approvals.total, 1)} aprobados. El evento arranca cuando apruebes todo.
              </span>
            </span>
            <span aria-hidden className="text-2xl">→</span>
          </Link>
        )}

        {closed && (
          <section aria-labelledby="cierre" className="aparece">
            <div className="vitrina-seccion">
              <h2 id="cierre">Resumen final</h2>
              <small>Cierre</small>
            </div>
            <div className="tarjeta grid grid-cols-3 gap-3 text-center">
              {[
                { n: done, t: "entregas cumplidas" },
                { n: view.photoCount, t: "fotos del evento" },
                { n: view.requests.filter((r) => r.status === "resolved").length, t: "pedidos atendidos" },
              ].map((m) => (
                <div key={m.t}>
                  <p className="font-mono text-4xl font-semibold tabular-nums" style={{ color: "var(--acento)" }}>
                    {m.n}
                  </p>
                  <p className="mt-1 text-sm text-ink-muted">{m.t}</p>
                </div>
              ))}
            </div>
            {!view.preview && (
              <Link href={`${base}/aprendizajes`} className="pedir-boton mt-3 w-full" data-tipo="mensaje">
                Cuéntanos cómo te fue
              </Link>
            )}
          </section>
        )}

        <section aria-labelledby="tablero">
          <div className="vitrina-seccion">
            <h2 id="tablero">Así vamos</h2>
            <small>
              {done} de {board.length} listos
            </small>
          </div>
          <ul className="pulso-chips" aria-label="Resumen">
            {ORDER.map((light) => {
              const n = board.filter((c) => luzDe(c) === light).length;
              return n > 0 ? (
                <li key={light} className={`pill pill-${light}`}>
                  {n} {PILL[light]}
                </li>
              ) : null;
            })}
          </ul>
          {board.length === 0 ? (
            <p className="tarjeta text-[15px] text-ink-muted">Muy pronto verás aquí cada parte de tu evento.</p>
          ) : (
            <ul className="pulso-tablero">
              {[...board].sort((a, b) => ORDER.indexOf(luzDe(a)) - ORDER.indexOf(luzDe(b))).map((c, i) => (
                <li key={c.id} className={`pulso-ficha luz-${luzDe(c)} aparece`} style={{ animationDelay: `${Math.min(i, 8) * 60}ms` }}>
                  <span className="punto" aria-hidden />
                  <p className="pulso-ficha-titulo">{c.title}</p>
                  <span className={`pill pill-${luzDe(c)}`}>{PILL[luzDe(c)]}</span>
                  {c.detail && <p className="mt-2 text-[13px] text-ink-muted">{c.detail}</p>}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="galeria">
          <div className="vitrina-seccion">
            <h2 id="galeria">Así va el montaje</h2>
            <small>{view.photoCount} fotos</small>
          </div>
          {before?.url && after?.url && (
            <div className="antes-despues mb-2">
              <Foto p={before} label="Antes" />
              <Foto p={after} label="Después" />
            </div>
          )}
          {gallery.length === 0 && !(before?.url && after?.url) ? (
            <p className="tarjeta text-[15px] text-ink-muted">
              {view.preview
                ? "Aún no marcas fotos. En Evidencias, toca «Mostrar al cliente» en las mejores."
                : "Muy pronto verás aquí las mejores fotos del montaje y del evento."}
            </p>
          ) : (
            <div className="galeria">
              {[...(before?.url && !after?.url ? [before] : []), ...(after?.url && !before?.url ? [after] : []), ...gallery].map((p) => (
                <figure key={p.id}>
                  <a href={p.url ?? "#"} target="_blank" rel="noreferrer">
                    {p.kind === "video" ? (
                      <video src={p.url ?? undefined} muted playsInline preload="metadata" />
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.url ?? ""} alt={p.caption ?? "Foto del evento"} loading="lazy" />
                    )}
                  </a>
                  <figcaption>
                    {p.caption && <span className="block">{p.caption}</span>}
                    <span className="font-mono text-[11px] text-ink-muted">
                      {formatDay(p.at, tz)} · {formatTime(p.at, tz)}
                    </span>
                  </figcaption>
                </figure>
              ))}
            </div>
          )}
        </section>

        <section aria-labelledby="bitacora">
          <div className="vitrina-seccion">
            <h2 id="bitacora">Minuto a minuto</h2>
            <small><span className="punto-vivo" aria-hidden /> en vivo</small>
          </div>
          {feed.length === 0 ? (
            <p className="tarjeta text-[15px] text-ink-muted">Aquí verás cada avance de tu evento, minuto a minuto. No necesitas llamar a nadie.</p>
          ) : (
            <ol className="linea tarjeta" aria-label="Bitácora del evento">
              {feed.slice(0, 40).map((f) => (
                <li key={f.key} data-tipo={f.tipo}>
                  <p className="font-mono text-xs text-ink-muted">
                    {formatDay(f.at, tz)} · {formatTime(f.at, tz)}
                    {f.label && <span className={f.tipo === "observation" ? "ml-2 text-[var(--naranja)]" : f.tipo === "ok" ? "ml-2 text-ok" : "ml-2 text-gold-300"}>{f.label}</span>}
                  </p>
                  <p className="mt-0.5 text-[17px] leading-snug">{f.text}</p>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section aria-labelledby="pedidos">
          <div className="vitrina-seccion">
            <h2 id="pedidos">Tus pedidos</h2>
            <small>Cliente pide</small>
          </div>
          {view.requests.length === 0 ? (
            <p className="tarjeta text-[15px] text-ink-muted">
              ¿Algo que olvidaste o quieres cambiar? Usa «Escribir» o «Comentar / adjuntar» abajo. Le llega al equipo al instante.
            </p>
          ) : (
            <ul className="grid gap-2">
              {view.requests.map((r) => (
                <li key={r.id} className="tarjeta">
                  <p className="flex items-center justify-between gap-2 font-mono text-xs text-ink-muted">
                    <span>
                      {r.kind === "mensaje" ? "Mensaje" : "Referencia"} · {formatDay(r.at, tz)} · {formatTime(r.at, tz)}
                    </span>
                    <span className={r.status === "resolved" ? "text-ok" : r.status === "acknowledged" ? "text-gold-300" : "text-ice-300"}>
                      {REQUEST_STATUS_LABEL[r.status]}
                    </span>
                  </p>
                  <p className="mt-1 text-[17px] leading-snug">{r.body}</p>
                  {(r.fileUrl || r.link) && (
                    <p className="mt-1 flex flex-wrap gap-3 text-sm">
                      {r.fileUrl && (
                        <a href={r.fileUrl} target="_blank" rel="noreferrer" className="underline">
                          📎 {r.fileName ?? "Archivo adjunto"}
                        </a>
                      )}
                      {r.link && (
                        <a href={r.link} target="_blank" rel="noreferrer noopener" className="underline">
                          🔗 Enlace
                        </a>
                      )}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <nav aria-label="Más de tu evento" className="mt-8 grid gap-2">
          <Link href={`${base}/minuto-a-minuto`} className="tarjeta flex min-h-12 items-center justify-between text-[16px]">
            Ver el minuto a minuto <span aria-hidden>→</span>
          </Link>
          {approvals && (
            <Link href={`${base}/aprobaciones`} className="tarjeta flex min-h-12 items-center justify-between text-[16px]">
              Tus aprobaciones <span aria-hidden>→</span>
            </Link>
          )}
          {budget && (
            <Link href={`${base}/presupuesto`} className="tarjeta flex min-h-12 items-center justify-between text-[16px]">
              Tu presupuesto <span aria-hidden>→</span>
            </Link>
          )}
        </nav>
      </main>

      <footer className="mando-firma mx-auto max-w-2xl px-5" aria-label="Hecho con MANDO">
        <p className="mando-firma-kicker">Este evento se controla con</p>
        <Logo variant="oscuro" className="mando-firma-logo" />
        <ul className="mando-firma-hechos">
          {HECHOS.map((h) => (
            <li key={h.t}>
              <span aria-hidden>{h.i}</span>
              <strong>{h.t}</strong>
              <small>{h.d}</small>
            </li>
          ))}
        </ul>
      </footer>

      <PedirBarra eventId={id} preview={view.preview} />
    </div>
  );
}


function Foto({ p, label }: { p: ClientPhoto; label: string }) {
  return (
    <figure>
      <a href={p.url ?? "#"} target="_blank" rel="noreferrer">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={p.url ?? ""} alt={`${label}: ${p.caption ?? "foto del montaje"}`} />
      </a>
      <span>{label}</span>
    </figure>
  );
}
