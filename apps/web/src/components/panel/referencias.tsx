"use client";

// Referencias del brief (decisión 125): imágenes y audios que muestran lo que el cliente quiere
// (un stand, una locución, un comercial). Cada una lleva su número para que el brief diga «según Ref. 2».

import { useRef, useState, useTransition } from "react";
import { registerBriefReference } from "@/app/actions/brief-ia";
import { transcribeAudio } from "@/app/actions/ia";
import { shrinkImage } from "@/app/panel/nuevo/brief-file-upload";
import { playTap } from "@/components/operacion/pieza";
import { inputClass } from "@/components/operacion/ui";
import { getBrowserClient } from "@/lib/supabase/browser";
import { referenceKind, referenceName, type ReferenceKind } from "@mando/core/event-sheet";

export type PendingRef = { id: string; file: File; kind: Exclude<ReferenceKind, "documento">; note: string };

const IMAGE_MAX = 15 * 1024 * 1024;
const AUDIO_MAX = 25 * 1024 * 1024;
const TRANSCRIBE_MAX = 4 * 1024 * 1024;
const MAX_REFS = 12;

/** Sube las referencias al cubo privado del evento y las deja registradas con su número y su nota. */
export async function uploadReferences(
  eventId: string,
  refs: readonly PendingRef[],
  firstNumber: number,
  onProgress?: (done: number) => void,
): Promise<{ saved: number; errors: string[] }> {
  const supabase = getBrowserClient();
  if (!supabase) return { saved: 0, errors: ["La app aún no está conectada a Supabase."] };
  const errors: string[] = [];
  let saved = 0;
  for (const [i, ref] of refs.entries()) {
    const n = firstNumber + i;
    let file = ref.file;
    if (ref.kind === "imagen") {
      try {
        file = await shrinkImage(ref.file);
      } catch {
        /* se sube tal cual */
      }
    }
    const ext = (file.name.split(".").pop() ?? (ref.kind === "imagen" ? "jpg" : "m4a")).toLowerCase().replace(/[^a-z0-9]/g, "") || "bin";
    const path = `${eventId}/brief/ref-${n}-${crypto.randomUUID()}.${ext}`;
    const { error } = await supabase.storage.from("evidences").upload(path, file, { contentType: file.type || "application/octet-stream", upsert: false });
    if (error) {
      errors.push(`${ref.file.name}: ${/row-level|policy|permission/i.test(error.message) ? "no tienes permiso para subirla aquí" : error.message}`);
      continue;
    }
    const r = await registerBriefReference(eventId, path, referenceName(n, ref.file.name), ref.note);
    if (!r.ok) errors.push(`${ref.file.name}: ${r.error}`);
    else saved++;
    onProgress?.(i + 1);
  }
  return { saved, errors };
}

function Preview({ refItem }: { refItem: PendingRef }) {
  // La vista previa vive mientras la pantalla esté abierta; el navegador la suelta al salir.
  const [url] = useState(() => URL.createObjectURL(refItem.file));
  return refItem.kind === "imagen" ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" className="h-16 w-16 shrink-0 rounded-xl object-cover" />
  ) : (
    <audio src={url} controls preload="none" className="h-10 w-full min-w-0" />
  );
}

function AudioToText({ refItem, onNote }: { refItem: PendingRef; onNote: (v: string) => void }) {
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (refItem.file.size > TRANSCRIBE_MAX) return <p className="text-xs text-ink-muted">Pesa más de 4 MB: escribe tú lo que dice o qué tomar de él.</p>;
  return (
    <>
      <button
        type="button"
        className="ref-accion"
        disabled={busy}
        onClick={() => {
          playTap("up");
          setError(null);
          const fd = new FormData();
          fd.append("audio", refItem.file);
          start(async () => {
            const r = await transcribeAudio(fd);
            if (!r.ok) return setError(r.error);
            onNote(`Dice: «${r.text.slice(0, 3500)}»`);
          });
        }}
      >
        {busy ? "Escuchando el audio…" : "Pasar a texto lo que dice"}
      </button>
      {error && <p className="text-xs text-[#ff6f86]">{error}</p>}
    </>
  );
}

/** Botones «Imágenes de referencia» y «Audios de referencia», y la lista con su número y su nota. */
export function ReferencePicker({
  refs,
  onChange,
  firstNumber = 1,
  disabled,
}: {
  refs: PendingRef[];
  onChange: (refs: PendingRef[]) => void;
  firstNumber?: number;
  disabled?: boolean;
}) {
  const images = useRef<HTMLInputElement>(null);
  const audios = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);

  function add(list: FileList | null, kind: PendingRef["kind"]) {
    const files = [...(list ?? [])];
    if (!files.length) return;
    setError(null);
    const next = [...refs];
    for (const file of files) {
      if (next.length >= MAX_REFS) {
        setError(`Hasta ${MAX_REFS} referencias por vez.`);
        break;
      }
      if (referenceKind(file.name, file.type) !== kind) {
        setError(`${file.name}: ${kind === "imagen" ? "elige una imagen" : "elige un audio"}.`);
        continue;
      }
      if (file.size > (kind === "imagen" ? IMAGE_MAX : AUDIO_MAX)) {
        setError(`${file.name} pesa más de ${kind === "imagen" ? 15 : 25} MB.`);
        continue;
      }
      next.push({ id: crypto.randomUUID(), file, kind, note: "" });
    }
    onChange(next);
  }
  const update = (id: string, note: string) => onChange(refs.map((r) => (r.id === id ? { ...r, note } : r)));

  return (
    <div className="space-y-2">
      <input ref={images} type="file" accept="image/*" multiple className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => (add(e.target.files, "imagen"), (e.target.value = ""))} />
      <input
        ref={audios}
        type="file"
        accept="audio/*,.opus,.ogg,.oga,.m4a,.mp3,.wav,.aac,.amr,.caf,.webm"
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => (add(e.target.files, "audio"), (e.target.value = ""))}
      />
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="ref-boton boton-vivo" disabled={disabled} onClick={() => (playTap("up"), images.current?.click())}>
          <svg aria-hidden viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="4" width="18" height="16" rx="3" />
            <circle cx="9" cy="10" r="2" />
            <path d="m21 16-5-5-9 9" />
          </svg>
          Imágenes de referencia
        </button>
        <button type="button" className="ref-boton boton-vivo" disabled={disabled} onClick={() => (playTap("up"), audios.current?.click())}>
          <svg aria-hidden viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 18V5l12-2v13" />
            <circle cx="6" cy="18" r="3" />
            <circle cx="18" cy="16" r="3" />
          </svg>
          Audios de referencia
        </button>
      </div>
      <p className="text-xs text-ink-muted">Un stand, un look, un comercial o una locución. Cada una lleva su número para que el brief diga «según Ref. 2».</p>
      {error && (
        <p role="alert" className="text-sm text-[#ff6f86]">
          {error}
        </p>
      )}
      {refs.length > 0 && (
        <ol className="space-y-2">
          {refs.map((r, i) => (
            <li key={r.id} className="ref-item">
              <div className="flex items-center gap-3">
                <span className="ref-numero">Ref. {firstNumber + i}</span>
                <span className="min-w-0 flex-1 truncate text-sm">{r.file.name}</span>
                <button
                  type="button"
                  className="min-h-11 px-2 text-sm text-ink-muted underline-offset-4 hover:underline"
                  disabled={disabled}
                  onClick={() => onChange(refs.filter((x) => x.id !== r.id))}
                >
                  Quitar
                </button>
              </div>
              <div className={`mt-2 flex gap-3 ${r.kind === "imagen" ? "items-start" : "flex-col"}`}>
                <Preview refItem={r} />
                <textarea
                  aria-label={`Qué tomar de la Ref. ${firstNumber + i}`}
                  rows={2}
                  maxLength={4000}
                  value={r.note}
                  disabled={disabled}
                  onChange={(e) => update(r.id, e.target.value)}
                  placeholder={r.kind === "imagen" ? "Qué tomar de esta imagen: el color, el tamaño del arco, el estilo…" : "Para qué sirve: el tono de la locución, la música, el ritmo…"}
                  className={`${inputClass} min-w-0 flex-1 py-2 text-sm`}
                />
              </div>
              {r.kind === "audio" && <AudioToText refItem={r} onNote={(v) => update(r.id, r.note ? `${r.note}\n${v}` : v)} />}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
