"use client";

import { useState } from "react";
import { applyRouteProposal, proposeRouteFromBrief, type RouteProposalItem } from "@/app/actions/brief-ia";
import { buttonPrimary, buttonSecondary } from "./ui";

const hhmm = (startIso: string, minutes: number, timeZone: string) =>
  new Intl.DateTimeFormat("es-PE", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone }).format(new Date(new Date(startIso).getTime() + minutes * 60_000));

/**
 * La hoja de ruta propuesta desde el brief (decisión 107). La IA solo propone: el backend la ve completa
 * y decide si reemplaza la hoja de ruta. Una vez que el evento empezó, los cambios van por «Registrar un cambio».
 */
export function RouteFromBrief({ eventId, startsAt, timezone }: { eventId: string; startsAt: string | null; timezone: string }) {
  const [busy, setBusy] = useState<"propose" | "apply" | null>(null);
  const [items, setItems] = useState<RouteProposalItem[] | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  if (!startsAt) return <p className="text-sm text-ink-muted">Primero pon la fecha y la hora del evento.</p>;
  return (
    <div>
      <p className="text-sm text-ink-muted">La IA de MANDO lee el brief guardado y arma la hoja de ruta del día. Tú la revisas antes de que reemplace la actual.</p>
      <button
        type="button"
        disabled={busy !== null}
        className={`${buttonSecondary} mt-2`}
        onClick={async () => {
          setBusy("propose");
          setNote(null);
          const r = await proposeRouteFromBrief(eventId);
          if (r.ok) setItems(r.items);
          else setNote({ ok: false, text: r.error });
          setBusy(null);
        }}
      >
        {busy === "propose" ? "La IA de MANDO está armando la hoja de ruta… (hasta 2 minutos)" : items ? "Proponer otra" : "Proponer la hoja de ruta desde el brief"}
      </button>
      {items && (
        <>
          <ol className="mt-3 grid gap-1 text-sm">
            {items.map((it, i) => (
              <li key={i} className="flex gap-3">
                <span className="w-24 shrink-0 font-mono">
                  {hhmm(startsAt, it.inicio_min, timezone)}–{hhmm(startsAt, it.inicio_min + it.duracion_min, timezone)}
                </span>
                <span>
                  {it.titulo}
                  {it.clave && <span className="ml-2 font-semibold text-naranja">Clave</span>}
                  {!it.visible_cliente && <span className="ml-2 text-ink-muted">· interno</span>}
                </span>
              </li>
            ))}
          </ol>
          <p className="mt-3 text-sm">Si la usas, reemplaza toda la hoja de ruta actual. Queda en la bitácora.</p>
          <button
            type="button"
            disabled={busy !== null}
            className={`${buttonPrimary} mt-2`}
            onClick={async () => {
              setBusy("apply");
              const r = await applyRouteProposal(eventId, items);
              if (r.ok) {
                setItems(null);
                setNote({ ok: true, text: `Listo: la hoja de ruta tiene ${r.count} actividades.` });
              } else setNote({ ok: false, text: r.error });
              setBusy(null);
            }}
          >
            {busy === "apply" ? "Guardando…" : "Usar esta hoja de ruta"}
          </button>
        </>
      )}
      {note && (
        <p role={note.ok ? "status" : "alert"} className="mt-2 text-sm">
          {note.text}
        </p>
      )}
    </div>
  );
}
