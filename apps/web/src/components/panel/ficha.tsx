"use client";

// Piezas de la ficha del evento (decisiones 121 a 126). Las usan la pantalla de crear evento y el panel del evento.

import { useState, useTransition } from "react";
import { analyzeAccess, findPlace, saveZoneSheet } from "@/app/actions/ubicacion";
import { ZoneSheetView } from "@/components/panel/zona";
import { whatsappLink } from "@mando/core/guests";
import { guessAddress, placeShareText, type PlaceGuess, type ZoneSheet } from "@mando/core/zone-sheet";
import { playTap } from "@/components/operacion/pieza";
import { buttonGhost, inputClass } from "@/components/operacion/ui";
import {
  CLIENT_ZONES,
  clientTimeSentence,
  createdStamp,
  mapEmbedUrl,
  mapLinks,
  normalizeSocial,
  SERVICE_CODE_EXAMPLE,
  SOCIAL_NETWORKS,
  socialLabel,
  socialUrl,
  type GeoPoint,
  type SocialNetwork,
} from "@mando/core/event-sheet";

const label = "block text-sm font-medium";

function LockIcon() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="10" width="16" height="11" rx="2" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" />
    </svg>
  );
}

/** Código interno (orden de servicio): lo pone la base al crear el evento y nadie lo edita. */
export function ServiceCodeBox({ code, createdAt }: { code?: string | null; createdAt?: string | null }) {
  return (
    <div className="codigo-interno" aria-label="Código interno del evento">
      <span className="codigo-interno-candado">
        <LockIcon />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-mono text-[11px] uppercase tracking-[0.16em] text-ink-muted">Código interno · orden de servicio</span>
        <span className="mt-0.5 block truncate font-mono text-lg font-semibold tracking-wide">{code ?? SERVICE_CODE_EXAMPLE}</span>
        <span className="mt-0.5 block text-xs text-ink-muted">
          {code && createdAt
            ? `Creado el ${createdStamp(createdAt)}. No se puede editar.`
            : code
              ? "No se puede editar."
              : "Se genera solo al crear el evento, con la fecha y la hora exactas del servidor. No se puede editar."}
        </span>
      </span>
    </div>
  );
}

/**
 * Dirección del evento y su punto en el mapa (decisiones 121 y 133). La IA corrige y completa lo que escribió el productor
 * y pregunta «¿Quisiste decir…?» antes de usarlo; el lugar se abre en Google Maps o Waze y se manda por WhatsApp;
 * «Analizar accesos» arma la ficha de zona de referencia.
 */
export function MapPicker({
  address,
  onAddress,
  point,
  onPoint,
  named = false,
  disabled,
  near = "",
  eventId,
  when,
  zone = null,
  onZone,
}: {
  address: string;
  onAddress: (v: string) => void;
  point: GeoPoint | null;
  onPoint: (p: GeoPoint | null) => void;
  /** En un formulario: manda direccion, lat, lng y zona con él. */
  named?: boolean;
  disabled?: boolean;
  /** Pista de ciudad o lugar (el campo «Lugar»), para que la IA no confunda dos sitios con el mismo nombre. */
  near?: string;
  /** Si el evento ya existe, la ficha de zona se guarda en él. */
  eventId?: string;
  /** Fecha y hora del evento, para las alertas de tráfico. */
  when?: string;
  zone?: ZoneSheet | null;
  onZone?: (z: ZoneSheet | null) => void;
}) {
  const [link, setLink] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [guess, setGuess] = useState<{ g: PlaceGuess & { aproximado: boolean }; point: GeoPoint | null } | null>(null);
  const [busy, startBusy] = useTransition();
  const [analyzing, startAnalyzing] = useTransition();
  const [zoneNote, setZoneNote] = useState<{ ok: boolean; text: string } | null>(null);
  const links = mapLinks({ address, point });
  const share = links ? whatsappLink(placeShareText({ name: zone?.lugar ?? null, address: address.trim() || null, google: links.google, waze: links.waze })) : null;

  function locate(text: string) {
    if (!text.trim()) return setError("Escribe la dirección o el nombre del lugar, o pega el enlace del mapa.");
    playTap("up");
    setError(null);
    setNote(null);
    setGuess(null);
    startBusy(async () => {
      const r = await findPlace(text, near);
      if (!r.ok) return setError(r.error);
      if (r.guess?.corregido) return setGuess({ g: r.guess, point: r.point });
      if (!r.point) return setError("No encontré ese lugar en el mapa. Pega el enlace de Google Maps o usa «Estoy aquí».");
      onPoint(r.point);
      if (r.guess?.aproximado) setNote("Punto aproximado de la IA de MANDO: revísalo en el mapa. Si no es exacto, pega el enlace de Google Maps.");
      else setNote(r.label ? `Lo ubiqué en: ${r.label}. Revisa que el punto sea el correcto.` : "Ubicación lista. Revisa que el punto sea el correcto.");
    });
  }

  function acceptGuess() {
    if (!guess) return;
    playTap("up");
    onAddress(guessAddress(guess.g));
    if (guess.point) onPoint(guess.point);
    setNote(
      guess.point
        ? guess.g.aproximado
          ? "Listo. El punto es aproximado: revísalo en el mapa."
          : "Listo. Revisa que el punto del mapa sea el correcto."
        : "Dirección corregida. No encontré el punto exacto: pega el enlace de Google Maps o usa «Estoy aquí».",
    );
    setGuess(null);
  }

  function rejectGuess() {
    playTap("down");
    setGuess(null);
    setNote("Escribe el nombre del lugar con el distrito y la ciudad, o pega el enlace de Google Maps.");
  }

  function here() {
    if (!navigator.geolocation) return setError("Este teléfono no comparte su ubicación.");
    playTap("up");
    setError(null);
    setGuess(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        onPoint({ lat: Math.round(pos.coords.latitude * 1e6) / 1e6, lng: Math.round(pos.coords.longitude * 1e6) / 1e6 });
        setNote(`Ubicación tomada de este equipo (precisión de unos ${Math.round(pos.coords.accuracy)} m).`);
      },
      () => setError("No pude leer tu ubicación. Revisa el permiso de ubicación del navegador."),
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  }

  function analyze() {
    playTap("up");
    setZoneNote(null);
    startAnalyzing(async () => {
      const r = await analyzeAccess({ eventId: eventId ?? null, address, point, when: when ?? null });
      if (!r.ok) return setZoneNote({ ok: false, text: r.error });
      onZone?.(r.sheet);
      if (eventId)
        setZoneNote(
          r.saved
            ? { ok: true, text: "Ficha de zona guardada en el evento. Quedó en la bitácora." }
            : { ok: false, text: r.saveError ?? "La ficha no se guardó." },
        );
      else setZoneNote({ ok: true, text: "Se guarda en el evento al crearlo." });
    });
  }

  function removeZone() {
    playTap("down");
    setZoneNote(null);
    if (!eventId) return onZone?.(null);
    startAnalyzing(async () => {
      const r = await saveZoneSheet(eventId, null);
      if (!r.ok) return setZoneNote({ ok: false, text: r.error });
      onZone?.(null);
    });
  }

  return (
    <div className="space-y-2">
      <label htmlFor="direccion" className={label}>
        Dirección o nombre del lugar
      </label>
      <input
        id="direccion"
        name={named ? "direccion" : undefined}
        maxLength={300}
        value={address}
        disabled={disabled}
        onChange={(e) => onAddress(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            locate(address);
          }
        }}
        placeholder="Parque de la Exposición, Lima · o Av. Javier Prado Este 4200, Surco"
        className={inputClass}
        autoComplete="street-address"
      />
      <p className="text-xs text-ink-muted">No importa si no conoces la zona: escríbelo como te lo dijeron y la IA de MANDO lo corrige y lo ubica.</p>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="mapa-boton boton-vivo" disabled={disabled || busy} onClick={() => locate(address)}>
          {busy ? "Buscando…" : "Ubicar en el mapa"}
        </button>
        <button type="button" className="mapa-boton" disabled={disabled || busy} onClick={here}>
          Estoy aquí
        </button>
      </div>
      {guess && (
        <div className="quisiste" role="alertdialog" aria-label="¿Quisiste decir?">
          <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-gold-300">¿Quisiste decir…?</p>
          {guess.g.nombre && <p className="mt-1 text-lg font-semibold leading-snug">{guess.g.nombre}</p>}
          <p className="text-sm">{guess.g.direccion}</p>
          {guess.g.nota && <p className="mt-1 text-xs text-ink-muted">{guess.g.nota}</p>}
          {guess.point && (
            <div className="mapa-marco mt-2">
              <iframe title="Mapa del lugar sugerido" src={mapEmbedUrl(guess.point)} loading="lazy" className="block h-40 w-full border-0" referrerPolicy="no-referrer" />
            </div>
          )}
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button type="button" className="mapa-boton boton-vivo" onClick={acceptGuess} disabled={disabled}>
              Sí, es ahí
            </button>
            <button type="button" className="mapa-boton" onClick={rejectGuess} disabled={disabled}>
              No, es otro
            </button>
          </div>
        </div>
      )}
      <input
        aria-label="Enlace de Google Maps o Waze"
        value={link}
        disabled={disabled}
        onChange={(e) => setLink(e.target.value)}
        onPaste={(e) => {
          const pasted = e.clipboardData.getData("text");
          if (/^https?:\/\//i.test(pasted.trim())) setTimeout(() => locate(pasted), 0);
        }}
        onBlur={() => link.trim() && locate(link)}
        placeholder="O pega aquí el enlace de Google Maps o Waze"
        className={`${inputClass} text-sm`}
        inputMode="url"
      />
      {named && (
        <>
          <input type="hidden" name="lat" value={point?.lat ?? ""} />
          <input type="hidden" name="lng" value={point?.lng ?? ""} />
          <input type="hidden" name="zona" value={zone ? JSON.stringify(zone) : ""} />
        </>
      )}
      {error && (
        <p role="alert" className="text-sm text-[#ff6f86]">
          {error}
        </p>
      )}
      {note && <p className="text-xs text-ink-muted">{note}</p>}
      {point && (
        <div className="mapa-marco">
          <iframe title="Mapa del lugar del evento" src={mapEmbedUrl(point)} loading="lazy" className="block h-56 w-full border-0" referrerPolicy="no-referrer" />
          <p className="px-3 py-1.5 font-mono text-[11px] text-ink-muted">
            {point.lat}, {point.lng} · mapa © OpenStreetMap
          </p>
        </div>
      )}
      {links && (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <a href={links.google} target="_blank" rel="noreferrer" className="mapa-boton">
              Ir con Google Maps
            </a>
            <a href={links.waze} target="_blank" rel="noreferrer" className="mapa-boton">
              Ir con Waze
            </a>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {share && (
              <a href={share} target="_blank" rel="noreferrer" className={buttonGhost}>
                Mandar el lugar por WhatsApp
              </a>
            )}
            {point && (
              <button type="button" className="min-h-11 px-3 text-sm text-ink-muted underline-offset-4 hover:underline" onClick={() => onPoint(null)} disabled={disabled}>
                Quitar el punto
              </button>
            )}
          </div>
        </div>
      )}
      {(address.trim() || point) && (
        <div className="zona-caja">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-sm font-semibold">¿Quieres analizar las zonas de acceso?</p>
              <p className="text-xs text-ink-muted">Avenidas, ingresos de carga y público, evacuación, estacionamiento, clínica, comisaría y tráfico. Es una referencia.</p>
            </div>
            <button type="button" className="mapa-boton boton-vivo" disabled={disabled || analyzing || busy} onClick={analyze}>
              {analyzing ? "Analizando la zona…" : zone ? "Analizar de nuevo" : "Analizar accesos"}
            </button>
          </div>
          {analyzing && <p className="mt-2 text-xs text-ink-muted">La IA de MANDO busca el lugar en internet. Puede tardar hasta un minuto.</p>}
          {zoneNote && (
            <p role={zoneNote.ok ? "status" : "alert"} className={`mt-2 text-sm ${zoneNote.ok ? "text-ok" : "text-[#ff6f86]"}`}>
              {zoneNote.text}
            </p>
          )}
          {zone && (
            <div className="mt-3 space-y-2">
              <ZoneSheetView sheet={zone} />
              <div className="flex flex-wrap gap-2">
                {eventId && (
                  <a href={`/eventos/${eventId}/locacion#zona`} className={buttonGhost}>
                    Ver e imprimir
                  </a>
                )}
                <button type="button" className="min-h-11 px-3 text-sm text-ink-muted underline-offset-4 hover:underline" onClick={removeZone} disabled={disabled || analyzing}>
                  Quitar la ficha de zona
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** «Hora según cliente»: dónde está el cliente y qué hora es para él cuando empieza el evento. */
export function ClientTimeField({
  value,
  onChange,
  keyIso,
  eventZone,
  named = false,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  /** La hora clave del evento, si ya está elegida. */
  keyIso: string | null;
  eventZone: string;
  named?: boolean;
  disabled?: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor="zona_cliente" className={label}>
        Hora según cliente
      </label>
      <select id="zona_cliente" name={named ? "zona_cliente" : undefined} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} className={inputClass}>
        <option value="">El cliente está en la misma zona del evento</option>
        {CLIENT_ZONES.map((z) => (
          <option key={z.zona} value={z.zona}>
            Cliente en {z.nombre}
          </option>
        ))}
      </select>
      {value && keyIso ? (
        <p className="hora-cliente" aria-live="polite">
          {clientTimeSentence(keyIso, eventZone, value)}
        </p>
      ) : (
        <p className="text-xs text-ink-muted">Si el cliente mira desde otro país, MANDO le muestra cada hora también en la suya.</p>
      )}
    </div>
  );
}

/** Cuentas oficiales del evento o de la marca: para monitorearlas y, más adelante, publicar los momentos wow. */
export function SocialFields({
  values,
  onChange,
  named = false,
  disabled,
}: {
  values: Partial<Record<SocialNetwork, string>>;
  onChange: (network: SocialNetwork, value: string) => void;
  named?: boolean;
  disabled?: boolean;
}) {
  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className={label}>Cuentas oficiales en redes</legend>
      <p className="text-xs text-ink-muted">Escribe la cuenta o pega el enlace del perfil. Sirven para monitorear el evento y, más adelante, publicar los momentos wow.</p>
      <div className="grid gap-2 sm:grid-cols-2">
        {SOCIAL_NETWORKS.map((n) => {
          const raw = values[n.clave] ?? "";
          const clean = normalizeSocial(n.clave, raw);
          return (
            <div key={n.clave} className="space-y-1">
              <label htmlFor={`red_${n.clave}`} className="text-xs font-medium text-ink-muted">
                {n.nombre}
                {n.nota ? ` · ${n.nota}` : ""}
              </label>
              <div className="red-campo" data-mal={clean === null ? "" : undefined}>
                <span aria-hidden className="red-arroba">
                  {n.clave === "linkedin" ? "in/" : "@"}
                </span>
                <input
                  id={`red_${n.clave}`}
                  name={named ? `red_${n.clave}` : undefined}
                  value={raw}
                  disabled={disabled}
                  maxLength={200}
                  onChange={(e) => onChange(n.clave, e.target.value)}
                  placeholder={n.ejemplo}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  className="min-h-11 w-full min-w-0 bg-transparent pr-3 text-base text-ink outline-none placeholder:text-ink-muted/70"
                />
              </div>
              {clean === null ? (
                <p className="text-xs text-[#ff6f86]">Así no se lee como cuenta de {n.nombre}.</p>
              ) : clean ? (
                <a href={socialUrl(n.clave, clean)} target="_blank" rel="noreferrer" className="block truncate text-xs text-ice-300 underline-offset-4 hover:underline">
                  {socialLabel(n.clave, clean)} ↗
                </a>
              ) : null}
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}
