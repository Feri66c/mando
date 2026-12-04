"use client";

// Piezas de la ficha del evento (decisiones 121 a 126). Las usan la pantalla de crear evento y el panel del evento.

import { useState, useTransition } from "react";
import { locatePlace } from "@/app/actions/ficha";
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

/** Dirección del evento y su punto en el mapa, con Google Maps y Waze. */
export function MapPicker({
  address,
  onAddress,
  point,
  onPoint,
  named = false,
  disabled,
}: {
  address: string;
  onAddress: (v: string) => void;
  point: GeoPoint | null;
  onPoint: (p: GeoPoint | null) => void;
  /** En un formulario: manda direccion, lat y lng con él. */
  named?: boolean;
  disabled?: boolean;
}) {
  const [link, setLink] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, startBusy] = useTransition();
  const links = mapLinks({ address, point });

  function locate(text: string) {
    if (!text.trim()) return setError("Escribe la dirección o pega el enlace del mapa.");
    playTap("up");
    setError(null);
    setNote(null);
    startBusy(async () => {
      const r = await locatePlace(text);
      if (!r.ok) return setError(r.error);
      onPoint(r.point);
      setNote(r.label ? `Lo ubiqué en: ${r.label}. Revisa que el punto sea el correcto.` : "Ubicación lista. Revisa que el punto sea el correcto.");
    });
  }

  function here() {
    if (!navigator.geolocation) return setError("Este teléfono no comparte su ubicación.");
    playTap("up");
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        onPoint({ lat: Math.round(pos.coords.latitude * 1e6) / 1e6, lng: Math.round(pos.coords.longitude * 1e6) / 1e6 });
        setNote(`Ubicación tomada de este equipo (precisión de unos ${Math.round(pos.coords.accuracy)} m).`);
      },
      () => setError("No pude leer tu ubicación. Revisa el permiso de ubicación del navegador."),
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  }

  return (
    <div className="space-y-2">
      <label htmlFor="direccion" className={label}>
        Dirección del evento
      </label>
      <input
        id="direccion"
        name={named ? "direccion" : undefined}
        maxLength={300}
        value={address}
        disabled={disabled}
        onChange={(e) => onAddress(e.target.value)}
        placeholder="Av. Javier Prado Este 4200, Santiago de Surco, Lima"
        className={inputClass}
        autoComplete="street-address"
      />
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="mapa-boton boton-vivo" disabled={disabled || busy} onClick={() => locate(address)}>
          {busy ? "Buscando…" : "Ubicar en el mapa"}
        </button>
        <button type="button" className="mapa-boton" disabled={disabled || busy} onClick={here}>
          Estoy aquí
        </button>
      </div>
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
        <div className="flex flex-wrap gap-2">
          <a href={links.google} target="_blank" rel="noreferrer" className={buttonGhost}>
            Abrir en Google Maps
          </a>
          <a href={links.waze} target="_blank" rel="noreferrer" className={buttonGhost}>
            Abrir en Waze
          </a>
          {point && (
            <button type="button" className="min-h-11 px-3 text-sm text-ink-muted underline-offset-4 hover:underline" onClick={() => onPoint(null)} disabled={disabled}>
              Quitar el punto
            </button>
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
