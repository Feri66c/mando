"use client";

import { useState, useTransition } from "react";
import { saveEventPrintables } from "@/app/actions/ficha";
import { PrintSwitch } from "@/components/panel/imprimir";
import { buttonPrimary } from "@/components/operacion/ui";
import { customModule } from "@mando/core/custom-event";

/** Qué se imprime (decisión 128): un botón por componente del evento; se guarda junto y queda en la bitácora. */
export function PrintablesForm({ eventId, modules, printable }: { eventId: string; modules: string[]; printable: string[] }) {
  const [on, setOn] = useState<Set<string>>(() => new Set(printable));
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, start] = useTransition();
  const changed = on.size !== printable.length || printable.some((k) => !on.has(k));
  const items = modules.map((k) => customModule(k)).filter((m) => m !== null);

  return (
    <div className="space-y-3">
      <ul className="imprimir-lista">
        {items.map((m) => (
          <li key={m.clave} className="imprimir-fila">
            <span className="min-w-0 flex-1">
              <span className="block font-semibold leading-snug">{m.nombre}</span>
              <span className="block text-xs text-ink-muted">{on.has(m.clave) ? "Quien lo vea lo puede imprimir o exportar." : "Solo tú lo imprimes o exportas."}</span>
            </span>
            <PrintSwitch
              name={m.nombre}
              on={on.has(m.clave)}
              disabled={saving}
              onToggle={() => {
                setResult(null);
                setOn((prev) => {
                  const next = new Set(prev);
                  if (next.has(m.clave)) next.delete(m.clave);
                  else next.add(m.clave);
                  return next;
                });
              }}
            />
          </li>
        ))}
      </ul>
      {result && (
        <p role={result.ok ? "status" : "alert"} className={result.ok ? "text-sm text-ok" : "border border-critical/40 bg-critical/10 px-3 py-2 text-sm"}>
          {result.text}
        </p>
      )}
      <button
        type="button"
        className={`${buttonPrimary} boton-vivo w-full`}
        disabled={saving || !changed}
        onClick={() =>
          start(async () => {
            const r = await saveEventPrintables(eventId, [...on]);
            setResult(r.ok ? { ok: true, text: r.message ?? "Guardado." } : { ok: false, text: r.error ?? "Algo falló." });
          })
        }
      >
        {saving ? "Guardando…" : changed ? "Guardar qué se imprime" : "Sin cambios"}
      </button>
    </div>
  );
}
