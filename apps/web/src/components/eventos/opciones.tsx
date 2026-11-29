"use client";

import { useState, useTransition } from "react";
import { setArchived, setBlock, setHidden, setPriority } from "@/app/actions/vista-eventos";
import { buttonGhost, inputClass } from "@/components/operacion/ui";

const PRIORITIES = [
  { value: 1, label: "Alta" },
  { value: 2, label: "Media" },
  { value: 3, label: "Baja" },
] as const;

const DELETE_REASONS = [
  { value: "crisis", label: "Crisis" },
  { value: "actualizacion", label: "Actualización" },
  { value: "cancelado", label: "Cancelado" },
  { value: "duplicado", label: "Duplicado" },
  { value: "prueba", label: "Era de prueba" },
] as const;

type Result = { ok: boolean; error: string | null };

/**
 * Cuadro de opciones de cada tarjeta (decisión 100). Se abre con la casilla «Opciones».
 * Cualquiera: prioridad y ocultar de su lista. Solo el backend: bloquear (crisis o actualización) y eliminar.
 */
export function EventOptions({
  eventId,
  eventName,
  priority,
  hidden,
  isBackend,
  blockedReason,
}: {
  eventId: string;
  eventName: string;
  priority: 1 | 2 | 3;
  hidden: boolean;
  isBackend: boolean;
  blockedReason: "crisis" | "actualizacion" | null;
}) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<"none" | "block" | "delete">("none");
  const [blockReason, setBlockReason] = useState<"crisis" | "actualizacion">("crisis");
  const [note, setNote] = useState("");
  const [deleteReason, setDeleteReason] = useState<string>("actualizacion");

  const run = (fn: () => Promise<Result>) =>
    start(async () => {
      const r = await fn();
      setError(r.ok ? null : r.error);
      if (r.ok) setStep("none");
    });

  const chip = (active: boolean) =>
    `min-h-11 border px-4 text-sm font-medium transition-colors ${
      active ? "border-gold-500 bg-gold-500 text-navy-950" : "border-line text-ink hover:bg-surface-200"
    }`;
  const danger = "min-h-11 bg-critical px-4 text-sm font-semibold text-white disabled:opacity-60";

  return (
    <div className="mt-2">
      <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm text-ink-muted">
        <input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} className="size-5 accent-gold-500" />
        Opciones
      </label>
      {open && (
        <div className="mt-2 space-y-4 border border-line bg-surface-100 p-4" aria-label={`Opciones de ${eventName}`}>
          <fieldset>
            <legend className="font-mono text-xs uppercase tracking-[0.14em] text-ink-muted">Prioridad en mi lista</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {PRIORITIES.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  disabled={pending}
                  aria-pressed={priority === p.value}
                  className={chip(priority === p.value)}
                  onClick={() => run(() => setPriority(eventId, p.value))}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </fieldset>

          <button type="button" disabled={pending} className={buttonGhost} onClick={() => run(() => setHidden(eventId, !hidden))}>
            {hidden ? "Mostrar en mi lista" : "Ocultar de mi lista"}
          </button>

          {isBackend && (
            <div className="space-y-3 border-t border-line pt-4">
              <p className="font-mono text-xs uppercase tracking-[0.14em] text-ink-muted">Solo productor general</p>
              {blockedReason ? (
                <button type="button" disabled={pending} className={buttonGhost} onClick={() => run(() => setBlock(eventId, null, ""))}>
                  {pending ? "Desbloqueando…" : "Desbloquear evento"}
                </button>
              ) : step === "block" ? (
                <div className="space-y-3">
                  <p className="text-sm">Mientras esté bloqueado, nadie más del equipo entra. ¿Por qué lo bloqueas?</p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" aria-pressed={blockReason === "crisis"} className={chip(blockReason === "crisis")} onClick={() => setBlockReason("crisis")}>
                      Crisis
                    </button>
                    <button
                      type="button"
                      aria-pressed={blockReason === "actualizacion"}
                      className={chip(blockReason === "actualizacion")}
                      onClick={() => setBlockReason("actualizacion")}
                    >
                      Actualización
                    </button>
                  </div>
                  <input
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    maxLength={300}
                    placeholder="Nota para el equipo (opcional)"
                    className={inputClass}
                    aria-label="Nota para el equipo"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button type="button" disabled={pending} className={danger} onClick={() => run(() => setBlock(eventId, blockReason, note))}>
                      {pending ? "Bloqueando…" : "Bloquear evento"}
                    </button>
                    <button type="button" className={buttonGhost} onClick={() => setStep("none")}>
                      Cancelar
                    </button>
                  </div>
                </div>
              ) : (
                <button type="button" className={buttonGhost} onClick={() => setStep("block")}>
                  Bloquear evento…
                </button>
              )}

              {step === "delete" ? (
                <div className="space-y-3">
                  <p className="text-sm">
                    El evento sale de la lista de todo el equipo y va a la papelera. Se puede restaurar; la bitácora no se borra.
                  </p>
                  <select value={deleteReason} onChange={(e) => setDeleteReason(e.target.value)} className={inputClass} aria-label="Motivo">
                    {DELETE_REASONS.map((r) => (
                      <option key={r.value} value={r.value}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" disabled={pending} className={danger} onClick={() => run(() => setArchived(eventId, deleteReason))}>
                      {pending ? "Eliminando…" : "Eliminar evento"}
                    </button>
                    <button type="button" className={buttonGhost} onClick={() => setStep("none")}>
                      Cancelar
                    </button>
                  </div>
                </div>
              ) : (
                step !== "block" && (
                  <button type="button" className={buttonGhost} onClick={() => setStep("delete")}>
                    Eliminar evento…
                  </button>
                )
              )}
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm text-critical">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** Botón «Restaurar» de la papelera. */
export function RestoreEvent({ eventId }: { eventId: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        disabled={pending}
        className={buttonGhost}
        onClick={() =>
          start(async () => {
            const r = await setArchived(eventId, null);
            setError(r.ok ? null : r.error);
          })
        }
      >
        {pending ? "Restaurando…" : "Restaurar"}
      </button>
      {error && <span className="text-sm text-critical">{error}</span>}
    </span>
  );
}
