"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { lastMinuteAction, movableItemsAction, scheduleChangeAction, type MovableItem } from "@/app/actions/operacion";
import { formatDay, formatTime, zonedDate } from "@mando/core/time";
import { LAST_MINUTE_KINDS, MAX_EVIDENCE_BYTES, evidencePath, sha256Hex } from "@mando/core/evidence";
import { getBrowserClient } from "@/lib/supabase/browser";
import { buttonGhost, buttonPrimary, inputClass } from "./ui";

type Status = { kind: "idle" } | { kind: "working"; text: string } | { kind: "ok"; text: string; goTo: string | null; goName: string } | { kind: "error"; text: string };

/**
 * Registrar un cambio (decisiones 80 y 108): la única entrada para todo lo que cambia. Se elige qué cambia, se cuenta
 * en una línea y, si hay, se adjunta el comprobante. El servidor lo marca con su urgencia (con tiempo, 48 h, 24 h o
 * último minuto) según la hora del evento, avisa a la cadena de mando y lo deja en la bitácora.
 * «Cambio de horario» se hace en un solo paso (decisión 114): se elige la actividad y los minutos, y la hoja de ruta
 * se mueve sola, arrastrando lo que viene después.
 */
const MINUTES = [5, 10, 15, 30, 45, 60];

export function UltimoMinuto({ eventId, timeZone }: { eventId: string; timeZone?: string | null }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [items, setItems] = useState<MovableItem[] | null>(null);
  const [itemId, setItemId] = useState("");
  const [later, setLater] = useState(true);
  const [minutes, setMinutes] = useState<number | null>(null);
  const chosen = LAST_MINUTE_KINDS.find((k) => k.clave === kind) ?? null;

  const reset = () => {
    setOpen(false);
    setKind(null);
    setNote("");
    setFile(null);
    setItemId("");
    setLater(true);
    setMinutes(null);
    if (fileRef.current) fileRef.current.value = "";
  };

  const isSchedule = chosen?.clave === "horario";

  function choose(clave: string) {
    setKind(clave);
    setStatus({ kind: "idle" });
    if (clave === "horario" && items === null) {
      movableItemsAction(eventId).then((list) => {
        setItems(list);
        if (list.length > 0) setItemId((cur) => cur || list[0].id);
      });
    }
  }

  async function save() {
    if (!chosen) return;
    if (isSchedule) {
      if (!itemId) return setStatus({ kind: "error", text: "Elige qué actividad se mueve." });
      if (!minutes) return setStatus({ kind: "error", text: "Elige cuántos minutos." });
    } else if (!note.trim()) return setStatus({ kind: "error", text: "Cuenta en una línea qué cambió." });
    try {
      let filePath: string | null = null;
      let sha: string | null = null;
      if (file) {
        if (file.size > MAX_EVIDENCE_BYTES) throw new Error("El archivo pesa más de 50 MB.");
        setStatus({ kind: "working", text: "Subiendo el comprobante…" });
        sha = await sha256Hex(await file.arrayBuffer());
        const supabase = getBrowserClient();
        if (!supabase) throw new Error("La app aún no está conectada a Supabase.");
        filePath = evidencePath(eventId, crypto.randomUUID(), file.name);
        const { error } = await supabase.storage.from("evidences").upload(filePath, file, { contentType: file.type || "application/octet-stream", upsert: false });
        if (error) throw new Error(/row-level|policy|permission/i.test(error.message) ? "No tienes permiso para subir archivos aquí." : `No se pudo subir: ${error.message}`);
      }
      setStatus({ kind: "working", text: "Anotando en la bitácora…" });
      const capturedAt = new Date().toISOString();
      const result = isSchedule
        ? await scheduleChangeAction({ eventId, itemId, minutes: (later ? 1 : -1) * (minutes ?? 0), note, filePath, sha256: sha, capturedAt })
        : await lastMinuteAction({ eventId, kind: chosen.clave, note, filePath, sha256: sha, capturedAt });
      if (!result.ok) throw new Error(result.error ?? "No se pudo guardar.");
      setStatus({ kind: "ok", text: result.message ?? "Anotado.", goTo: isSchedule ? null : chosen.ir_a, goName: chosen.nombre });
      setItems(null);
      reset();
    } catch (e) {
      const message = e instanceof Error ? e.message : "Algo falló.";
      setStatus({ kind: "error", text: /failed to fetch|network/i.test(message) ? "Sin señal: intenta de nuevo cuando vuelva la conexión." : message });
    }
  }

  const working = status.kind === "working";
  return (
    <div>
      <button type="button" onClick={() => { setOpen(true); setStatus({ kind: "idle" }); }} className="ultimo-minuto" aria-haspopup="dialog">
        <span aria-hidden className="ultimo-minuto-icono">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="square">
            <path d="M12 2.5 L21.5 12 L12 21.5 L2.5 12 Z" />
            <path d="M12 7.5 V12.5 H15.5" />
          </svg>
        </span>
        <span className="min-w-0 text-left">
          <span className="block font-display text-2xl font-bold leading-none">Registrar un cambio</span>
          <span className="mt-1 block text-sm font-medium opacity-80">Personal, proveedor, horario, locación o permiso. MANDO marca la urgencia y avisa.</span>
        </span>
      </button>

      {status.kind === "ok" && (
        <p role="status" className="mt-2 text-sm text-ok">
          {status.text}{" "}
          {status.goTo && (
            <Link href={`/eventos/${eventId}/${status.goTo}`} className="font-semibold underline underline-offset-4">
              Completar el cambio ahora
            </Link>
          )}
        </p>
      )}

      {open && (
        <div className="aviso-fondo" role="dialog" aria-modal="true" aria-labelledby="um-titulo">
          <div className="aviso max-h-[88dvh] overflow-y-auto">
            <p className="aviso-eyebrow">Registrar un cambio</p>
            <p id="um-titulo" className="aviso-titulo">{chosen ? chosen.nombre : "¿Qué cambia?"}</p>
            {!chosen ? (
              <ul className="mt-3 grid gap-2">
                {LAST_MINUTE_KINDS.map((k) => (
                  <li key={k.clave}>
                    <button type="button" onClick={() => choose(k.clave)} className="um-opcion">
                      <span className="font-display text-lg font-semibold leading-tight">{k.nombre}</span>
                      <span className="mt-0.5 block text-sm text-ink-muted">{k.ejemplo}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="mt-3">
                {isSchedule && (
                  <div className="grid gap-3">
                    <label className="block text-sm">
                      <span className="mb-1 block font-medium">Qué actividad se mueve</span>
                      {items === null ? (
                        <span className="block text-ink-muted">Cargando las actividades…</span>
                      ) : items.length === 0 ? (
                        <span className="block text-ink-muted">No hay actividades por mover en la hoja de ruta.</span>
                      ) : (
                        <select value={itemId} onChange={(e) => setItemId(e.target.value)} className={inputClass}>
                          {items.map((it) => (
                            <option key={it.id} value={it.id}>
                              {zonedDate(it.start, timeZone) !== zonedDate(new Date().toISOString(), timeZone) ? `${formatDay(it.start, timeZone)} · ` : ""}
                              {formatTime(it.start, timeZone)} · {it.title}
                            </option>
                          ))}
                        </select>
                      )}
                    </label>
                    <div role="group" aria-label="Hacia dónde" className="grid grid-cols-2 gap-2">
                      <button type="button" aria-pressed={later} onClick={() => setLater(true)} className={later ? buttonPrimary : buttonGhost}>
                        Se atrasa
                      </button>
                      <button type="button" aria-pressed={!later} onClick={() => setLater(false)} className={!later ? buttonPrimary : buttonGhost}>
                        Se adelanta
                      </button>
                    </div>
                    <div role="group" aria-label="Cuántos minutos" className="grid grid-cols-3 gap-2">
                      {MINUTES.map((m) => (
                        <button key={m} type="button" aria-pressed={minutes === m} onClick={() => setMinutes(m)} className={`${minutes === m ? buttonPrimary : buttonGhost} font-mono`}>
                          {m} min
                        </button>
                      ))}
                    </div>
                    <p className="text-sm text-ink-muted">Lo que viene después se mueve igual, solo.</p>
                  </div>
                )}
                <label className={`block text-sm ${isSchedule ? "mt-3" : ""}`}>
                  <span className="mb-1 block font-medium">{isSchedule ? "Por qué (opcional)" : "Qué cambió"}</span>
                  <textarea autoFocus={!isSchedule} rows={isSchedule ? 2 : 3} maxLength={400} value={note} onChange={(e) => setNote(e.target.value)} placeholder={isSchedule ? "El artista llegó tarde" : chosen.ejemplo} className={`${inputClass} py-2`} />
                </label>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*,application/pdf"
                  className="sr-only"
                  tabIndex={-1}
                  aria-label="Comprobante"
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                />
                <button type="button" onClick={() => fileRef.current?.click()} className={`${buttonGhost} mt-3 w-full`}>
                  {file ? `Comprobante: ${file.name}` : "Adjuntar comprobante o foto (opcional)"}
                </button>
                {status.kind === "error" && (
                  <p role="alert" className="mt-3 border border-critical/50 bg-critical/10 px-3 py-2 text-sm">
                    {status.text}
                  </p>
                )}
                <button type="button" onClick={save} disabled={working} className={`${buttonPrimary} mt-3 w-full`}>
                  {working ? status.text : isSchedule ? "Mover y registrar" : "Registrar el cambio"}
                </button>
              </div>
            )}
            <button type="button" onClick={chosen ? () => { setKind(null); setStatus({ kind: "idle" }); } : reset} disabled={working} className={`${buttonGhost} mt-2 w-full`}>
              {chosen ? "Volver" : "Cancelar"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
