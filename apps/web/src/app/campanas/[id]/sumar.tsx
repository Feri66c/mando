"use client";

import { useActionState, useState } from "react";
import { addActionPoint, addCampaignAction, type CampaignState } from "@/app/actions/campanas";
import { buttonPrimary, inputClass } from "@/components/operacion/ui";
import { fixRange, nextAction } from "@mando/core/campaign";

const idle: CampaignState = { ok: false, error: null };

function Result({ state }: { state: CampaignState }) {
  if (state.error) {
    return (
      <p role="alert" className="text-sm text-[#ff6f86]">
        {state.error}
      </p>
    );
  }
  return state.ok && state.message ? (
    <p role="status" className="text-sm text-ink-muted">
      {state.message}
    </p>
  ) : null;
}

function PointFields() {
  return (
    <div className="grid gap-2 sm:grid-cols-3">
      <input name="ciudad" maxLength={80} aria-label="Ciudad" placeholder="Ciudad · Lima" className={inputClass} />
      <input name="lugar" maxLength={120} aria-label="Locación" placeholder="Locación · Jockey Plaza" className={inputClass} />
      <input name="responsable" maxLength={80} aria-label="Responsable" placeholder="Responsable" className={inputClass} />
    </div>
  );
}

/** «Sumar acción»: nombre, desde / hasta, día central con su hora y el primer punto. */
export function AddActionForm({ campaignId, timezone, lastEnd, lastHour }: { campaignId: string; timezone: string; lastEnd: string; lastHour: string }) {
  const [state, action, pending] = useActionState(addCampaignAction, idle);
  const seed = nextAction(
    lastEnd ? { nombre: "", desde: lastEnd, hasta: lastEnd, central: lastEnd, hora: lastHour || "10:00", puntos: [] } : undefined,
  );
  const [range, setRange] = useState({ desde: seed.desde, hasta: seed.hasta, central: seed.central });
  const set = (patch: Partial<typeof range>) => setRange((r) => fixRange({ ...seed, ...r, ...patch }));
  return (
    <form action={action} className="caja-suave mt-3 space-y-3 bg-surface-100 p-4">
      <input type="hidden" name="campana" value={campaignId} />
      <input type="hidden" name="zona" value={timezone} />
      <input name="nombre" required maxLength={120} aria-label="Nombre de la acción" placeholder="Ej.: Activación por Navidad" className={`${inputClass} text-lg`} />
      <div className="grid grid-cols-2 gap-2">
        <label className="campana-campo">
          <span>Desde</span>
          <input name="desde" type="date" required value={range.desde} onChange={(e) => set({ desde: e.target.value })} className={`${inputClass} font-mono`} />
        </label>
        <label className="campana-campo">
          <span>Hasta</span>
          <input name="hasta" type="date" required min={range.desde || undefined} value={range.hasta} onChange={(e) => set({ hasta: e.target.value })} className={`${inputClass} font-mono`} />
        </label>
        <label className="campana-campo">
          <span>Día central</span>
          <input
            name="central"
            type="date"
            required
            min={range.desde || undefined}
            max={range.hasta || undefined}
            value={range.central}
            onChange={(e) => set({ central: e.target.value })}
            className={`${inputClass} font-mono`}
          />
        </label>
        <label className="campana-campo">
          <span>Hora</span>
          <input name="hora" type="time" required defaultValue={lastHour || "10:00"} className={`${inputClass} font-mono`} />
        </label>
      </div>
      <p className="text-sm font-semibold">Primer punto de activación</p>
      <PointFields />
      <p className="text-xs text-ink-muted">Copia el tipo, el minuto a minuto base, el cliente y el brief madre. Después suma más puntos a la acción.</p>
      <button type="submit" disabled={pending} className={`${buttonPrimary} w-full`}>
        {pending ? "Sumando…" : "Sumar acción"}
      </button>
      <Result state={state} />
    </form>
  );
}

/** «+ Sumar punto» dentro de una acción ya creada. */
export function AddPointForm({ actionId }: { actionId: string }) {
  const [state, action, pending] = useActionState(addActionPoint, idle);
  return (
    <details className="mt-2">
      <summary className="campana-sumar cursor-pointer list-none text-center">+ Sumar punto</summary>
      <form action={action} className="mt-2 space-y-2">
        <input type="hidden" name="accion" value={actionId} />
        <PointFields />
        <button type="submit" disabled={pending} className={`${buttonPrimary} w-full`}>
          {pending ? "Sumando…" : "Sumar punto"}
        </button>
        <Result state={state} />
      </form>
    </details>
  );
}
