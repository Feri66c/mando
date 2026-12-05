"use client";

import { useRef, useState, useTransition } from "react";
import { saveEventLook } from "@/app/actions/ficha";
import { buttonGhost, buttonPrimary } from "@/components/operacion/ui";
import { getBrowserClient } from "@/lib/supabase/browser";
import { ACCENTS, accentOf, coverPath } from "@mando/core/look";

const MAX_COVER_BYTES = 5 * 1024 * 1024;

/** Fondo de la cabecera del evento: la portada (si hay) bajo un velo oscuro, y la línea de su color abajo. */
export function Portada({ color, url }: { color: string; url: string | null }) {
  return (
    <div aria-hidden className="portada" data-con-foto={url ? "" : undefined} style={{ "--acento": color } as React.CSSProperties}>
      {/* Enlace firmado del cubo privado (cambia cada hora) o vista previa local: no pasa por next/image. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url && <img src={url} alt="" />}
    </div>
  );
}

/** Decisión 144: el productor general elige el color acento del evento y una foto o logo para la cabecera. */
export function LookForm({
  eventId,
  eventName,
  accent,
  coverUrl,
  installed,
}: {
  eventId: string;
  eventName: string;
  accent: string;
  coverUrl: string | null;
  installed: boolean;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [pick, setPick] = useState(accent);
  const [preview, setPreview] = useState<string | null>(coverUrl);
  const [clear, setClear] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, start] = useTransition();
  const color = accentOf(pick).color;

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    setMsg(null);
    if (!file) return;
    if (file.size > MAX_COVER_BYTES) {
      setMsg({ ok: false, text: "La foto pesa más de 5 MB. Usa una versión más liviana." });
      e.target.value = "";
      return;
    }
    setClear(false);
    setPreview(URL.createObjectURL(file));
  }

  function save() {
    setMsg(null);
    start(async () => {
      try {
        const file = fileRef.current?.files?.[0] ?? null;
        let path: string | null = null;
        if (file && !clear) {
          path = coverPath(eventId, crypto.randomUUID(), file.name);
          if (!path) throw new Error("La portada tiene que ser una imagen PNG, JPG o WebP.");
          const supabase = getBrowserClient();
          if (!supabase) throw new Error("La app aún no está conectada a Supabase.");
          const { error } = await supabase.storage.from("evidences").upload(path, file, { contentType: file.type || "application/octet-stream", upsert: false });
          if (error) throw new Error(/row-level|policy|permission/i.test(error.message) ? "No tienes permiso para subir la portada." : `No se pudo subir: ${error.message}`);
        }
        const r = await saveEventLook(eventId, { accent: pick, coverPath: path, clearCover: clear });
        setMsg({ ok: r.ok, text: r.ok ? (r.message ?? "Guardado.") : (r.error ?? "No se pudo guardar.") });
        if (r.ok && fileRef.current) fileRef.current.value = "";
      } catch (e) {
        setMsg({ ok: false, text: e instanceof Error ? e.message : "No se pudo guardar." });
      }
    });
  }

  return (
    <div className="space-y-5">
      {!installed && (
        <p className="text-sm text-[#ff6f86]">Falta instalar la pieza 44 en la base de datos. Hasta entonces el evento se ve con el amarillo de MANDO.</p>
      )}

      <div className="cabecera-muestra" style={{ "--acento": color } as React.CSSProperties}>
        <Portada color={color} url={clear ? null : preview} />
        <p className="relative font-mono text-xs uppercase tracking-[0.14em] text-ice-300">Así se ve la cabecera</p>
        <p className="nombre-evento relative mt-1 font-display text-2xl font-bold leading-tight">{eventName}</p>
      </div>

      <fieldset>
        <legend className="font-display text-lg font-semibold">¿Qué color quieres darle a tu evento?</legend>
        <p className="mt-0.5 text-sm text-ink-muted">Tiñe la cabecera, el nombre y la línea del evento. Rojo, verde y naranja no están: son del semáforo.</p>
        <div className="cartilla mt-3" role="radiogroup" aria-label="Color del evento">
          {ACCENTS.map((a) => (
            <label key={a.clave} className="cartilla-color" style={{ "--acento": a.color } as React.CSSProperties} data-elegido={pick === a.clave ? "" : undefined}>
              <input type="radio" name="acento" value={a.clave} checked={pick === a.clave} onChange={() => setPick(a.clave)} className="sr-only" />
              <i aria-hidden />
              <span>{a.nombre}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div>
        <p className="font-display text-lg font-semibold">¿Quieres poner una foto en la cabecera?</p>
        <p className="mt-0.5 text-sm text-ink-muted">Una foto del lugar, del producto o el logo de la marca. PNG, JPG o WebP, hasta 5 MB. Se ve detrás del nombre, con un velo oscuro para que se lea.</p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <label className={`${buttonGhost} cursor-pointer`}>
            {preview && !clear ? "Cambiar la foto" : "Elegir foto"}
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" onChange={onFile} className="sr-only" />
          </label>
          {(preview || coverUrl) && !clear && (
            <button
              type="button"
              className="min-h-11 px-2 text-sm text-ink-muted underline underline-offset-4"
              onClick={() => {
                setClear(true);
                setPreview(null);
                if (fileRef.current) fileRef.current.value = "";
              }}
            >
              Quitar la foto
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={save} disabled={busy} className={buttonPrimary}>
          {busy ? "Guardando…" : "Guardar el look"}
        </button>
        {msg && (
          <p role="status" className={`text-sm ${msg.ok ? "text-ok" : "text-[#ff6f86]"}`}>
            {msg.text}
          </p>
        )}
      </div>
    </div>
  );
}
