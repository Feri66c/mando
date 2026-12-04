"use client";

import { useActionState, useState } from "react";
import { addCampaignDate, type CampaignState } from "@/app/actions/campanas";
import { buttonPrimary, inputClass } from "@/components/operacion/ui";
import { addDays } from "@mando/core/campaign";

const idle: CampaignState = { ok: false, error: null };

/** «Sumar fecha»: copia la última fecha (tipo, cliente, brief madre) a un día nuevo. */
export function AddDateForm({
  campaignId,
  timezone,
  lastDay,
  lastHour,
  lastVenue,
}: {
  campaignId: string;
  timezone: string;
  lastDay: string;
  lastHour: string;
  lastVenue: string;
}) {
  const [state, action, pending] = useActionState(addCampaignDate, idle);
  const [day, setDay] = useState(lastDay ? addDays(lastDay, 1) : "");
  return (
    <form action={action} className="caja-suave mt-3 space-y-3 bg-surface-100 p-4">
      <input type="hidden" name="campana" value={campaignId} />
      <input type="hidden" name="zona" value={timezone} />
      <div className="grid grid-cols-2 gap-2">
        <input
          name="fecha"
          type="date"
          required
          aria-label="Día"
          value={day}
          onChange={(e) => setDay(e.target.value)}
          className={`${inputClass} font-mono`}
        />
        <input name="hora" type="time" required aria-label="Hora" defaultValue={lastHour || "10:00"} className={`${inputClass} font-mono`} />
        <input name="nombre" maxLength={60} aria-label="Nombre de la fecha" placeholder="Ej.: Día 4 · Cierre" className={inputClass} />
        <input name="lugar" maxLength={120} aria-label="Lugar" defaultValue={lastVenue} placeholder="Lugar" className={inputClass} />
      </div>
      <p className="text-xs text-ink-muted">
        Copia el tipo, el minuto a minuto base, el cliente y el brief madre de la última fecha. El equipo se invita en la nueva fecha.
      </p>
      <button type="submit" disabled={pending} className={`${buttonPrimary} w-full`}>
        {pending ? "Sumando…" : "Sumar fecha"}
      </button>
      {state.error && (
        <p role="alert" className="text-sm text-[#ff6f86]">
          {state.error}
        </p>
      )}
      {state.ok && state.message && (
        <p role="status" className="text-sm text-ink-muted">
          {state.message}
        </p>
      )}
    </form>
  );
}
