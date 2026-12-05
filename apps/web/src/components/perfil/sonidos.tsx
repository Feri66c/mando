"use client";

import { useRef, useSyncExternalStore } from "react";
import {
  NIVELES,
  PREFERENCIAS_INICIALES,
  SONIDOS,
  alCambiarPreferencias,
  guardarPreferencias,
  preferenciasActuales,
  tocarSonido,
  type Nivel,
  type Preferencias,
  type SonidoId,
} from "@/lib/sonidos";

/** Mi perfil · Sonido de los botones (decisión 144): escucha los 5 sonidos y elige uno por nivel. */
export function SonidoPicker() {
  const guardadas = useSyncExternalStore(alCambiarPreferencias, preferenciasActuales, () => null);
  const listo = guardadas !== null;
  const prefs: Preferencias = guardadas ?? PREFERENCIAS_INICIALES;

  const elegir = (nivel: Nivel, id: SonidoId) => guardarPreferencias({ ...prefs, [nivel]: id });

  return (
    <div className="space-y-5">
      <label className="flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-2xl border border-line px-4">
        <span className="text-base font-semibold">Botones con sonido</span>
        <input
          type="checkbox"
          className="h-6 w-6 accent-gold-500"
          data-sonido="no"
          checked={!prefs.silencio}
          onChange={(e) => {
            guardarPreferencias({ ...prefs, silencio: !e.target.checked });
          }}
        />
      </label>

      {NIVELES.map((n) => (
        <section key={n.nivel} className="space-y-3 border-l-2 border-gold-500 pl-4">
          <div>
            <h3 className="font-display text-lg font-bold uppercase tracking-wide">{n.nombre}</h3>
            <p className="text-sm text-ink-muted">{n.detalle}</p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {SONIDOS.map((s) => (
              <Opcion key={s.id} nombre={s.nombre} detalle={s.detalle} id={s.id} elegido={listo && prefs[n.nivel] === s.id} onElegir={() => elegir(n.nivel, s.id)} />
            ))}
          </div>
          <button
            type="button"
            data-sonido={prefs.silencio ? "no" : String(n.nivel)}
            className="inline-flex min-h-11 items-center justify-center rounded-full border border-line px-4 text-sm font-semibold text-ink"
          >
            Probar: «{n.ejemplo}»
          </button>
        </section>
      ))}

      <p className="text-sm text-ink-muted">
        Toca cada sonido para escucharlo: suena al presionar y otra vez al soltar. Lo que elijas se guarda en este teléfono o computadora y
        cambia al instante en toda la app.
      </p>
    </div>
  );
}

function Opcion({ id, nombre, detalle, elegido, onElegir }: { id: SonidoId; nombre: string; detalle: string; elegido: boolean; onElegir: () => void }) {
  const down = useRef(false);
  const release = () => {
    if (!down.current) return;
    down.current = false;
    tocarSonido(id, "down");
  };
  return (
    <button
      type="button"
      data-sonido="no"
      aria-pressed={elegido}
      onPointerDown={() => {
        down.current = true;
        tocarSonido(id, "up");
      }}
      onPointerUp={release}
      onPointerLeave={release}
      onPointerCancel={release}
      onClick={onElegir}
      className={`flex min-h-16 flex-col items-start justify-center rounded-2xl border px-4 py-2 text-left transition ${
        elegido ? "border-gold-500 bg-gold-500/15 shadow-[inset_0_0_0_1.5px_var(--gold-300,#ffc46b)]" : "border-line bg-surface-000"
      }`}
    >
      <span className="flex w-full items-center justify-between gap-2 text-base font-semibold">
        {nombre}
        {elegido && <span className="font-mono text-xs uppercase tracking-[0.14em] text-gold-300">Elegido</span>}
      </span>
      <span className="text-sm text-ink-muted">{detalle}</span>
    </button>
  );
}
