"use client";

import { useState } from "react";
import { playTap } from "@/components/operacion/pieza";
import { inputClass } from "@/components/operacion/ui";
import { CAMPAIGN_MAX_DATES, nextDate, repeatDates, type CampaignDateInput } from "@mando/core/campaign";

/**
 * Las fechas de una campaña (decisión 131): cada fila es un evento completo con su día, hora, nombre y lugar.
 * «Sumar fecha» copia la última un día después; «Repetir» arma varias de una vez, cada día o cada semana.
 */
export function CampaignDates({
  dates,
  onChange,
  disabled,
}: {
  dates: CampaignDateInput[];
  onChange: (next: CampaignDateInput[]) => void;
  disabled?: boolean;
}) {
  const [count, setCount] = useState(5);
  const [every, setEvery] = useState<"dia" | "semana">("dia");
  const set = (i: number, patch: Partial<CampaignDateInput>) =>
    onChange(dates.map((d, j) => (j === i ? { ...d, ...patch } : d)));
  const full = dates.length >= CAMPAIGN_MAX_DATES;

  return (
    <div className="campana-fechas">
      <input type="hidden" name="fechas" value={JSON.stringify(dates)} />
      <ol className="space-y-3">
        {dates.map((d, i) => (
          <li key={i} className="campana-fecha">
            <div className="flex items-center justify-between gap-2">
              <span className="campana-fecha-n">Fecha {i + 1}</span>
              {dates.length > 1 && (
                <button
                  type="button"
                  className="campana-quitar"
                  disabled={disabled}
                  onClick={() => {
                    playTap("down");
                    onChange(dates.filter((_, j) => j !== i));
                  }}
                  aria-label={`Quitar la fecha ${i + 1}`}
                >
                  Quitar
                </button>
              )}
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <input
                type="date"
                aria-label={`Día de la fecha ${i + 1}`}
                required
                value={d.fecha}
                disabled={disabled}
                onChange={(e) => set(i, { fecha: e.target.value })}
                className={`${inputClass} font-mono`}
              />
              <input
                type="time"
                aria-label={`Hora de la fecha ${i + 1}`}
                required
                value={d.hora}
                disabled={disabled}
                onChange={(e) => set(i, { hora: e.target.value })}
                className={`${inputClass} font-mono`}
              />
              <input
                aria-label={`Nombre de la fecha ${i + 1}`}
                maxLength={60}
                value={d.nombre}
                disabled={disabled}
                onChange={(e) => set(i, { nombre: e.target.value })}
                placeholder={`Ej.: Día ${i + 1} · Inauguración`}
                className={inputClass}
              />
              <input
                aria-label={`Lugar de la fecha ${i + 1}`}
                maxLength={120}
                value={d.lugar}
                disabled={disabled}
                onChange={(e) => set(i, { lugar: e.target.value })}
                placeholder="Lugar (si cambia)"
                className={inputClass}
              />
            </div>
          </li>
        ))}
      </ol>
      <button
        type="button"
        className="campana-sumar"
        disabled={disabled || full}
        onClick={() => {
          playTap("up");
          onChange([...dates, nextDate(dates[dates.length - 1])]);
        }}
      >
        + Sumar fecha
      </button>
      <div className="campana-repetir">
        <span className="text-sm font-semibold">Repetir desde la fecha 1:</span>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input
            type="number"
            min={1}
            max={CAMPAIGN_MAX_DATES}
            value={count}
            aria-label="Cuántas fechas"
            disabled={disabled}
            onChange={(e) => setCount(Number(e.target.value))}
            className={`${inputClass} w-20 font-mono`}
          />
          <select
            value={every}
            aria-label="Cada cuánto"
            disabled={disabled}
            onChange={(e) => setEvery(e.target.value as "dia" | "semana")}
            className={`${inputClass} w-auto`}
          >
            <option value="dia">fechas, una cada día</option>
            <option value="semana">fechas, una cada semana</option>
          </select>
          <button
            type="button"
            className="campana-sumar w-auto px-4"
            disabled={disabled || !dates[0]?.fecha}
            onClick={() => {
              playTap("up");
              const rows = repeatDates(dates[0].fecha, dates[0].hora, count, every);
              // Se respeta el lugar de la primera fecha en todas.
              onChange(rows.map((r) => ({ ...r, lugar: dates[0].lugar })));
            }}
          >
            Armar
          </button>
        </div>
        <p className="mt-1 text-xs text-ink-muted">
          Reemplaza la lista. Después ajusta los nombres, horas o lugares que cambien.
        </p>
      </div>
    </div>
  );
}
