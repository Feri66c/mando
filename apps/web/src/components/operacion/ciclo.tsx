"use client";

import { useState } from "react";
import { reopenEventAction, startEventAction } from "@/app/actions/cierre";
import { buttonPrimary, buttonSecondary } from "./ui";

/**
 * El ciclo del evento lo lleva el reloj (decisión 103): entra en vivo a su hora y se cierra solo 12 horas
 * después del final. Aquí el backend puede adelantar el inicio o reabrir un evento cerrado.
 */
export function LifecycleButton({ eventId, mode }: { eventId: string; mode: "start" | "reopen" }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const start = mode === "start";
  return (
    <div className="mt-3">
      <p className="text-sm text-ink-muted">
        {start
          ? "El evento entra en vivo solo a su hora de inicio y se cierra solo 12 horas después del final. Si ya empezó, adelántalo."
          : "Si el evento se cerró antes de tiempo, puedes reabrirlo. Ya no se cerrará solo: ciérralo a mano al terminar."}
      </p>
      {!note?.ok && (
        <button
          type="button"
          disabled={busy}
          className={`${start ? buttonPrimary : buttonSecondary} mt-2`}
          onClick={async () => {
            setBusy(true);
            const r = start ? await startEventAction(eventId) : await reopenEventAction(eventId);
            setNote({ ok: r.ok, text: r.ok ? (r.message ?? "Listo.") : (r.error ?? "Algo falló.") });
            setBusy(false);
          }}
        >
          {busy ? "Guardando…" : start ? "Empezar ahora" : "Reabrir evento"}
        </button>
      )}
      {note && (
        <p role={note.ok ? "status" : "alert"} className="mt-2 text-sm">
          {note.text}
        </p>
      )}
    </div>
  );
}
