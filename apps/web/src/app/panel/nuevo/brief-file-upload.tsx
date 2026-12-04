"use client";

import { useRef, useState, useTransition } from "react";
import { readBriefFile } from "@/app/actions/ia";
import { playTap } from "@/components/operacion/pieza";
import { BRIEF_FILE_ACCEPT, briefFileKind } from "@mando/core/brief-file";

const MAX_BYTES = 4 * 1024 * 1024;

/** Una foto o captura grande se achica a JPG en el teléfono para que viaje liviana (y una HEIC del iPhone se vuelve JPG). */
export async function shrinkImage(file: File): Promise<File> {
  if (file.size < 1.5 * 1024 * 1024 && /^image\/(png|jpeg|webp)$/.test(file.type)) return file;
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.88));
  if (!blob) throw new Error("No pude abrir esa imagen.");
  return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
}

/** «Adjuntar brief» (decisión 120): PDF, Word, texto o una captura; su texto sigue a la IA como si lo hubieras dictado. */
export function BriefFileUpload({ onText, disabled }: { onText: (text: string) => void; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [working, startWorking] = useTransition();

  function pick(picked: File | null) {
    if (input.current) input.current.value = "";
    if (!picked) return;
    setError(null);
    const kind = briefFileKind(picked.name, picked.type);
    if (!kind) return setError("Ese formato no lo leo. Sube un PDF, una captura, un Word (.docx) o un texto.");
    setName(picked.name);
    startWorking(async () => {
      let file = picked;
      if (kind === "image") {
        try {
          file = await shrinkImage(picked);
        } catch {
          return setError("No pude abrir esa imagen. Mándala como captura (PNG o JPG).");
        }
      }
      if (file.size > MAX_BYTES) return setError("El archivo pesa más de 4 MB. Manda una captura o un PDF más liviano.");
      const fd = new FormData();
      fd.append("archivo", file);
      const r = await readBriefFile(fd);
      if (!r.ok) return setError(r.error);
      onText(r.text);
    });
  }

  return (
    <div className="space-y-1">
      <input
        ref={input}
        type="file"
        accept={BRIEF_FILE_ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => pick(e.target.files?.[0] ?? null)}
      />
      <button
        type="button"
        className="subir-audio"
        disabled={disabled || working}
        onClick={() => {
          playTap("up");
          input.current?.click();
        }}
      >
        <svg aria-hidden viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14 3H6v18h12V7z" />
          <path d="M14 3v4h4M9 13h6M9 17h6" />
        </svg>
        {working ? `Leyendo ${name ?? "el brief"}…` : "O adjunta el brief: PDF, Word o captura"}
      </button>
      {error && (
        <p role="alert" className="text-sm text-[#ff6f86]">
          {error}
        </p>
      )}
    </div>
  );
}
