"use client";

import { useState } from "react";
import { applyBreakdownAction } from "@/app/actions/cierre";
import { buttonPrimary } from "./ui";

/** «Pasar al presupuesto»: los ítems del desglose guardado entran como partidas a costo 0. */
export function ApplyBreakdownButton({ breakdownId, applied }: { breakdownId: string; applied: boolean }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <div className="mt-3">
      <button
        type="button"
        disabled={busy}
        className={buttonPrimary}
        onClick={async () => {
          setBusy(true);
          const r = await applyBreakdownAction(breakdownId);
          setNote({ ok: r.ok, text: r.ok ? (r.message ?? "Listo.") : (r.error ?? "Algo falló.") });
          setBusy(false);
        }}
      >
        {busy ? "Pasando…" : applied ? "Pasar de nuevo los que falten" : "Pasar al presupuesto"}
      </button>
      {note && (
        <p role={note.ok ? "status" : "alert"} className="mt-2 text-sm">
          {note.text}
        </p>
      )}
    </div>
  );
}
