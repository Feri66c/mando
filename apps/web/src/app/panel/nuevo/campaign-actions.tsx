"use client";

import { playTap } from "@/components/operacion/pieza";
import { inputClass } from "@/components/operacion/ui";
import {
  ACTION_MAX_POINTS,
  CAMPAIGN_MAX_ACTIONS,
  actionDays,
  fixRange,
  nextAction,
  resizePoints,
  type CampaignActionInput,
  type CampaignPointInput,
} from "@mando/core/campaign";

/**
 * Las acciones de una campaña (decisión 132). Cada acción tiene su nombre, su rango (desde / hasta) y su día central;
 * ocurre en uno o varios puntos de activación (ciudad, locación y responsable). Cada punto nace como un evento completo.
 */
export function CampaignActions({
  actions,
  onChange,
  disabled,
  keyLabel,
}: {
  actions: CampaignActionInput[];
  onChange: (next: CampaignActionInput[]) => void;
  disabled?: boolean;
  /** Qué marca la hora del día central (la hora clave del tipo de evento). */
  keyLabel: string;
}) {
  const set = (i: number, patch: Partial<CampaignActionInput>, range = false) =>
    onChange(actions.map((a, j) => (j === i ? (range ? fixRange({ ...a, ...patch }) : { ...a, ...patch }) : a)));
  const setPoint = (i: number, k: number, patch: Partial<CampaignPointInput>) =>
    set(i, { puntos: actions[i].puntos.map((p, m) => (m === k ? { ...p, ...patch } : p)) });
  const total = actions.reduce((n, a) => n + Math.max(1, a.puntos.length), 0);

  return (
    <div className="campana-fechas">
      <input type="hidden" name="acciones" value={JSON.stringify(actions)} />
      <ol className="space-y-3">
        {actions.map((a, i) => {
          const n = i + 1;
          const days = actionDays(a.desde, a.hasta);
          return (
            <li key={i} className="campana-fecha">
              <div className="flex items-center justify-between gap-2">
                <span className="campana-fecha-n">Acción {n}</span>
                {actions.length > 1 && (
                  <button
                    type="button"
                    className="campana-quitar"
                    disabled={disabled}
                    onClick={() => {
                      playTap("down");
                      onChange(actions.filter((_, j) => j !== i));
                    }}
                    aria-label={`Quitar la acción ${n}`}
                  >
                    Quitar
                  </button>
                )}
              </div>
              <input
                aria-label={`Nombre de la acción ${n}`}
                required
                maxLength={120}
                value={a.nombre}
                disabled={disabled}
                onChange={(e) => set(i, { nombre: e.target.value })}
                placeholder="Ej.: Activación por Fiestas Patrias"
                className={`${inputClass} mt-2 text-lg`}
              />
              <div className="mt-2 grid grid-cols-2 gap-2">
                <label className="campana-campo">
                  <span>Desde</span>
                  <input
                    type="date"
                    required
                    value={a.desde}
                    disabled={disabled}
                    onChange={(e) => set(i, { desde: e.target.value }, true)}
                    className={`${inputClass} font-mono`}
                  />
                </label>
                <label className="campana-campo">
                  <span>Hasta</span>
                  <input
                    type="date"
                    required
                    min={a.desde || undefined}
                    value={a.hasta}
                    disabled={disabled}
                    onChange={(e) => set(i, { hasta: e.target.value }, true)}
                    className={`${inputClass} font-mono`}
                  />
                </label>
                <label className="campana-campo">
                  <span>Día central</span>
                  <input
                    type="date"
                    required
                    min={a.desde || undefined}
                    max={a.hasta || undefined}
                    value={a.central}
                    disabled={disabled}
                    onChange={(e) => set(i, { central: e.target.value }, true)}
                    className={`${inputClass} font-mono`}
                  />
                </label>
                <label className="campana-campo">
                  <span>Hora · {keyLabel}</span>
                  <input
                    type="time"
                    required
                    value={a.hora}
                    disabled={disabled}
                    onChange={(e) => set(i, { hora: e.target.value })}
                    className={`${inputClass} font-mono`}
                  />
                </label>
              </div>
              {days > 0 && (
                <p className="mt-1 text-xs text-ink-muted">
                  {days} {days === 1 ? "día" : "días"} de acción. El minuto a minuto de cada punto se arma para el día central.
                </p>
              )}

              <div className="campana-puntos mt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold">Puntos de activación</span>
                  <label className="flex items-center gap-2 text-sm text-ink-muted">
                    ¿En cuántos?
                    <input
                      type="number"
                      min={1}
                      max={ACTION_MAX_POINTS}
                      value={a.puntos.length}
                      disabled={disabled}
                      onChange={(e) => set(i, { puntos: resizePoints(a.puntos, Number(e.target.value)) })}
                      className={`${inputClass} w-20 font-mono`}
                      aria-label={`Cuántos puntos tiene la acción ${n}`}
                    />
                  </label>
                </div>
                <ol className="mt-2 space-y-2">
                  {a.puntos.map((p, k) => (
                    <li key={k} className="campana-punto">
                      <div className="flex items-center justify-between gap-2">
                        <span className="campana-punto-n">Punto {k + 1}</span>
                        {a.puntos.length > 1 && (
                          <button
                            type="button"
                            className="campana-quitar"
                            disabled={disabled}
                            onClick={() => set(i, { puntos: a.puntos.filter((_, m) => m !== k) })}
                            aria-label={`Quitar el punto ${k + 1} de la acción ${n}`}
                          >
                            Quitar
                          </button>
                        )}
                      </div>
                      <div className="mt-1.5 grid gap-2 sm:grid-cols-3">
                        <input
                          aria-label={`Ciudad del punto ${k + 1}, acción ${n}`}
                          maxLength={80}
                          value={p.ciudad}
                          disabled={disabled}
                          onChange={(e) => setPoint(i, k, { ciudad: e.target.value })}
                          placeholder="Ciudad · Lima"
                          className={inputClass}
                        />
                        <input
                          aria-label={`Locación del punto ${k + 1}, acción ${n}`}
                          maxLength={120}
                          value={p.lugar}
                          disabled={disabled}
                          onChange={(e) => setPoint(i, k, { lugar: e.target.value })}
                          placeholder="Locación · Jockey Plaza"
                          className={inputClass}
                        />
                        <input
                          aria-label={`Responsable del punto ${k + 1}, acción ${n}`}
                          maxLength={80}
                          value={p.responsable}
                          disabled={disabled}
                          onChange={(e) => setPoint(i, k, { responsable: e.target.value })}
                          placeholder="Responsable"
                          className={inputClass}
                        />
                      </div>
                    </li>
                  ))}
                </ol>
                <button
                  type="button"
                  className="campana-sumar mt-2"
                  disabled={disabled || a.puntos.length >= ACTION_MAX_POINTS}
                  onClick={() => {
                    playTap("up");
                    set(i, { puntos: resizePoints(a.puntos, a.puntos.length + 1) });
                  }}
                >
                  + Sumar punto
                </button>
              </div>
            </li>
          );
        })}
      </ol>
      <button
        type="button"
        className="campana-sumar"
        disabled={disabled || actions.length >= CAMPAIGN_MAX_ACTIONS}
        onClick={() => {
          playTap("up");
          onChange([...actions, nextAction(actions[actions.length - 1])]);
        }}
      >
        + Sumar acción
      </button>
      <p className="text-xs text-ink-muted">
        {actions.length} {actions.length === 1 ? "acción" : "acciones"} · {total} {total === 1 ? "punto" : "puntos"}. Cada punto
        nace como un evento con su equipo, su minuto a minuto y su bitácora; la campaña los suma en un solo calendario.
      </p>
    </div>
  );
}
