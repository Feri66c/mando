"use client";

import { useState, useTransition } from "react";
import { saveEventSheet } from "@/app/actions/ficha";
import { ClientTimeField, MapPicker, ServiceCodeBox, SocialFields } from "@/components/panel/ficha";
import { playTap } from "@/components/operacion/pieza";
import { buttonPrimary } from "@/components/operacion/ui";
import type { EventSheet } from "@mando/core/data";
import type { GeoPoint, SocialNetwork } from "@mando/core/event-sheet";
import { formatDate, formatTime } from "@mando/core/time";
import type { ZoneSheet } from "@mando/core/zone-sheet";

/** Ficha del evento en su panel (decisiones 121 a 126): el código queda fijo; lo demás se completa o corrige aquí. */
export function SheetForm({
  eventId,
  sheet,
  keyIso,
  eventZone,
  venue,
  zone: savedZone,
}: {
  eventId: string;
  sheet: EventSheet;
  keyIso: string | null;
  eventZone: string;
  venue?: string | null;
  zone?: ZoneSheet | null;
}) {
  const [zone, setZone] = useState<ZoneSheet | null>(savedZone ?? null);
  const [address, setAddress] = useState(sheet.address ?? "");
  const [point, setPoint] = useState<GeoPoint | null>(sheet.point);
  const [clientZone, setClientZone] = useState(sheet.clientTimezone ?? "");
  const [social, setSocial] = useState<Partial<Record<SocialNetwork, string>>>(sheet.social);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, startSaving] = useTransition();

  function save() {
    playTap("up");
    setResult(null);
    startSaving(async () => {
      const r = await saveEventSheet(eventId, { address, point, clientTimezone: clientZone, social: social as Record<string, string> });
      setResult(r.ok ? { ok: true, text: r.message ?? "Ficha guardada." } : { ok: false, text: r.error ?? "Algo falló." });
    });
  }

  return (
    <div className="space-y-5">
      <ServiceCodeBox code={sheet.serviceCode} createdAt={sheet.createdAt} />
      {!sheet.installed && (
        <p className="ambar text-sm">
          Falta instalar la pieza 35 en la base de datos: hasta entonces el evento no tiene código interno y la ficha no se guarda. Te la dejé lista en Supabase.
        </p>
      )}
      <MapPicker
        address={address}
        onAddress={setAddress}
        point={point}
        onPoint={setPoint}
        disabled={saving}
        near={venue ?? ""}
        eventId={eventId}
        when={keyIso ? `${formatDate(keyIso, eventZone)}, ${formatTime(keyIso, eventZone)}` : undefined}
        zone={zone}
        onZone={setZone}
      />
      <ClientTimeField value={clientZone} onChange={setClientZone} keyIso={keyIso} eventZone={eventZone} disabled={saving} />
      <SocialFields values={social} onChange={(k, v) => setSocial((prev) => ({ ...prev, [k]: v }))} disabled={saving} />
      {result && (
        <p role={result.ok ? "status" : "alert"} className={result.ok ? "text-sm text-ok" : "border border-critical/40 bg-critical/10 px-3 py-2 text-sm"}>
          {result.text}
        </p>
      )}
      <button type="button" onClick={save} disabled={saving || !sheet.installed} className={`${buttonPrimary} boton-vivo w-full`}>
        {saving ? "Guardando…" : "Guardar la ficha"}
      </button>
    </div>
  );
}
