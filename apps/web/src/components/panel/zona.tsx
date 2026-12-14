// Ficha de zona (decisión 133): la vista que arma la IA del lugar del evento. Sin estado: sirve en el panel,
// en la pantalla de crear evento y en la Locación del equipo, y se imprime tal cual.

import { mapLinks, staticMapTiles } from "@mando/core/event-sheet";
import { formatDate, formatTime } from "@mando/core/time";
import {
  ZONE_ACCESS_LABEL,
  ZONE_DIFFICULTY_LABEL,
  ZONE_SERVICE_LABEL,
  ZONE_SHEET_NOTE,
  type ZoneSheet,
} from "@mando/core/zone-sheet";

const ICON: Record<string, string> = {
  avenidas: "M4 20 10 4M20 20 14 4M12 6v2M12 11v2M12 16v2",
  ingresos: "M10 17l5-5-5-5M15 12H3M15 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4",
  evacuacion: "M13 4a1.5 1.5 0 1 0 0 .1M9 20l2-6 3 2v4M11 14l1-5 4 3h3M12 9 8 11v3",
  estacionamiento: "M5 3h14v18H5zM9 17V7h4a3 3 0 0 1 0 6H9",
  servicios: "M12 3v18M3 12h18",
  trafico: "M12 3 2 21h20L12 3zM12 10v5M12 18v.01",
  consejos: "M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5V16h8v-2.5A6 6 0 0 0 12 3z",
};

function Icon({ name }: { name: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={ICON[name]} />
    </svg>
  );
}

function Block({ name, title, children }: { name: string; title: string; children: React.ReactNode }) {
  return (
    <section className="zona-bloque" data-zona={name}>
      <h3>
        <Icon name={name} />
        {title}
      </h3>
      {children}
    </section>
  );
}

function Items({ items }: { items: string[] }) {
  return (
    <ul>
      {items.map((t) => (
        <li key={t}>{t}</li>
      ))}
    </ul>
  );
}

export function ZoneSheetView({ sheet, timezone = "America/Lima", compact = false }: { sheet: ZoneSheet; timezone?: string; compact?: boolean }) {
  const map = sheet.punto ? staticMapTiles(sheet.punto, { zoom: 15, width: 720, height: 300 }) : null;
  const links = mapLinks({ address: sheet.direccion, point: sheet.punto });
  const when = new Date(sheet.generadaEl);
  const stamp = Number.isNaN(when.getTime()) ? "" : `${formatDate(sheet.generadaEl, timezone)}, ${formatTime(sheet.generadaEl, timezone)}`;

  return (
    <article className="zona-ficha" aria-label="Ficha de zona del lugar">
      <header className="zona-cabeza">
        <span className="zona-sello" data-nivel={sheet.dificultad}>
          {ZONE_DIFFICULTY_LABEL[sheet.dificultad]}
        </span>
        {sheet.lugar && <h2 className="font-display text-xl font-semibold leading-tight">{sheet.lugar}</h2>}
        {sheet.direccion && <p className="text-sm text-ink-muted">{sheet.direccion}</p>}
        {sheet.resumen && <p className="zona-resumen">{sheet.resumen}</p>}
      </header>

      {map && sheet.punto && !compact && (
        <div className="hoja-mapa zona-mapa" style={{ width: "100%", aspectRatio: `${map.width} / ${map.height}` }}>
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

      <div className="zona-rejilla">
        {sheet.trafico.length > 0 && (
          <Block name="trafico" title="Alerta de tráfico">
            <Items items={sheet.trafico} />
          </Block>
        )}
        {sheet.avenidas.length > 0 && (
          <Block name="avenidas" title="Avenidas principales">
            <Items items={sheet.avenidas} />
          </Block>
        )}
        {sheet.ingresos.length > 0 && (
          <Block name="ingresos" title="Ingresos">
            <ul>
              {sheet.ingresos.map((i) => (
                <li key={`${i.tipo}-${i.detalle}`}>
                  <strong>{ZONE_ACCESS_LABEL[i.tipo]}:</strong> {i.detalle}
                </li>
              ))}
            </ul>
          </Block>
        )}
        {sheet.evacuacion.length > 0 && (
          <Block name="evacuacion" title="Evacuación">
            <Items items={sheet.evacuacion} />
          </Block>
        )}
        {sheet.estacionamiento.length > 0 && (
          <Block name="estacionamiento" title="Estacionamiento">
            <Items items={sheet.estacionamiento} />
          </Block>
        )}
        {sheet.servicios.length > 0 && (
          <Block name="servicios" title="Clínica, comisaría y bomberos">
            <ul>
              {sheet.servicios.map((s) => (
                <li key={`${s.tipo}-${s.nombre}`}>
                  <strong>{ZONE_SERVICE_LABEL[s.tipo]}:</strong> {s.nombre}
                  {s.detalle ? ` · ${s.detalle}` : ""}
                </li>
              ))}
            </ul>
          </Block>
        )}
        {sheet.consejos.length > 0 && (
          <Block name="consejos" title="Para el día">
            <Items items={sheet.consejos} />
          </Block>
        )}
      </div>

      <footer className="zona-pie">
        <p className="zona-referencia">
          <strong>Referencia, no plano oficial.</strong> {ZONE_SHEET_NOTE}
          {!sheet.verificada && " Esta vez la IA de MANDO no pudo consultar internet: úsala con más cuidado."}
        </p>
        {links && !compact && (
          <p className="text-xs text-ink-muted">
            <a href={links.google} target="_blank" rel="noreferrer" className="underline-offset-4 hover:underline">
              Google Maps
            </a>
            {" · "}
            <a href={links.waze} target="_blank" rel="noreferrer" className="underline-offset-4 hover:underline">
              Waze
            </a>
            {sheet.punto ? ` · ${sheet.punto.lat}, ${sheet.punto.lng}` : ""}
          </p>
        )}
        {stamp && <p className="font-mono text-[11px] text-ink-muted">Armada por la IA de MANDO el {stamp}</p>}
        {sheet.fuentes.length > 0 && !compact && (
          <details className="text-xs text-ink-muted">
            <summary className="cursor-pointer">Fuentes consultadas ({sheet.fuentes.length})</summary>
            <ul className="mt-1 space-y-0.5">
              {sheet.fuentes.map((f) => {
                const url = f.match(/https?:\/\/\S+/)?.[0];
                return <li key={f}>{url ? <a href={url} target="_blank" rel="noreferrer" className="break-all underline-offset-4 hover:underline">{f}</a> : f}</li>;
              })}
            </ul>
          </details>
        )}
      </footer>
    </article>
  );
}
