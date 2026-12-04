"use client";

// Papelera (decisiones 100 y 129): restaurar, o elegir uno, varios o todos y borrarlos para siempre.
// Borrar para siempre pide escribir ELIMINAR; la base deja una constancia con el código interno que no se borra.

import { useState, useTransition } from "react";
import { purgeEvents } from "@/app/actions/vista-eventos";
import { RestoreEvent } from "@/components/eventos/opciones";
import { playTap } from "@/components/operacion/pieza";
import { buttonGhost, inputClass } from "@/components/operacion/ui";

export type TrashItem = { id: string; name: string; reason: string };

export function TrashList({ items }: { items: TrashItem[] }) {
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [asking, setAsking] = useState<string[] | null>(null);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const live = items.filter((i) => picked.has(i.id));
  const all = items.length > 0 && live.length === items.length;

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const ask = (ids: string[]) => {
    playTap("up");
    setError(null);
    setDone(null);
    setTyped("");
    setAsking(ids);
  };
  const names = (asking ?? []).map((id) => items.find((i) => i.id === id)?.name ?? "").filter(Boolean);

  return (
    <div className="mt-3 space-y-2">
      <div className="papelera-barra">
        <label className="papelera-check">
          <input
            type="checkbox"
            checked={all}
            ref={(el) => {
              if (el) el.indeterminate = live.length > 0 && !all;
            }}
            onChange={() => setPicked(all ? new Set() : new Set(items.map((i) => i.id)))}
            className="h-5 w-5 accent-[var(--gold-300)]"
          />
          <span>Seleccionar todo ({items.length})</span>
        </label>
        {live.length > 0 && (
          <button type="button" className="papelera-borrar" onClick={() => ask(live.map((i) => i.id))} disabled={pending}>
            Borrar para siempre ({live.length})
          </button>
        )}
      </div>

      {done && (
        <p role="status" className="text-sm text-ok">
          {done}
        </p>
      )}

      {asking && (
        <div role="alertdialog" aria-labelledby="papelera-titulo" className="papelera-confirmar">
          <p id="papelera-titulo" className="font-semibold">
            {asking.length === 1 ? "¿Borrar este evento para siempre?" : `¿Borrar estos ${asking.length} eventos para siempre?`}
          </p>
          <ul className="mt-1 list-disc pl-5 text-sm">
            {names.slice(0, 5).map((n) => (
              <li key={n}>{n}</li>
            ))}
            {names.length > 5 && <li>y {names.length - 5} más</li>}
          </ul>
          <p className="mt-2 text-sm">
            Se borra todo: hoja de ruta, bitácora, evidencias, documentos, equipo e invitaciones. <strong>No se puede deshacer.</strong> Solo
            queda una constancia con el código interno, el nombre, quién lo borró y cuándo.
          </p>
          <label htmlFor="papelera-eliminar" className="mt-3 block text-sm font-medium">
            Para confirmar, escribe ELIMINAR
          </label>
          <input
            id="papelera-eliminar"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            disabled={pending}
            className={`${inputClass} mt-1`}
          />
          {error && (
            <p role="alert" className="mt-2 text-sm text-[#ff6f86]">
              {error}
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              className="papelera-borrar"
              disabled={pending || typed.trim().toUpperCase() !== "ELIMINAR"}
              onClick={() =>
                start(async () => {
                  const ids = asking;
                  const r = await purgeEvents(ids, typed);
                  if (!r.ok) return setError(r.error);
                  playTap("down");
                  setPicked((prev) => new Set([...prev].filter((id) => !ids.includes(id))));
                  setAsking(null);
                  setDone(r.count === 1 ? "Evento borrado para siempre. Quedó la constancia." : `${r.count} eventos borrados para siempre. Quedó la constancia.`);
                })
              }
            >
              {pending ? "Borrando…" : "Borrar para siempre"}
            </button>
            <button type="button" className={buttonGhost} disabled={pending} onClick={() => setAsking(null)}>
              Cancelar
            </button>
          </div>
        </div>
      )}

      <ul className="space-y-2">
        {items.map((item) => (
          <li key={item.id} className="papelera-fila" data-on={picked.has(item.id) ? "" : undefined}>
            <label className="papelera-check min-w-0 flex-1">
              <input type="checkbox" checked={picked.has(item.id)} onChange={() => toggle(item.id)} className="h-5 w-5 shrink-0 accent-[var(--gold-300)]" />
              <span className="min-w-0">
                <span className="block font-medium">{item.name}</span>
                <span className="block text-sm text-ink-muted">Motivo: {item.reason}</span>
              </span>
            </label>
            <span className="flex flex-wrap items-center gap-2">
              <RestoreEvent eventId={item.id} />
              <button type="button" className="papelera-borrar-uno" onClick={() => ask([item.id])} disabled={pending} aria-label={`Borrar para siempre ${item.name}`}>
                Borrar
              </button>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
