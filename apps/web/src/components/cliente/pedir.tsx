"use client";

import { useRef, useState, useTransition } from "react";
import { clientAskAction } from "@/app/actions/cliente";
import { MAX_CLIENT_FILE_BYTES, clientFilePath } from "@mando/core/client-view";
import { getBrowserClient } from "@/lib/supabase/browser";

type Kind = "mensaje" | "referencia";

const COPY: Record<Kind, { title: string; hint: string; placeholder: string }> = {
  mensaje: {
    title: "Escribir a la producción",
    hint: "Lo que necesites. Le llega al instante a la producción como «Cliente pide».",
    placeholder: "Ej.: ¿Podemos sumar una pantalla en la entrada?",
  },
  referencia: {
    title: "Comentar o adjuntar una referencia",
    hint: "Algo que olvidaste, una foto, un arte o un enlace. Lo convertimos en una tarea para el equipo.",
    placeholder: "Ej.: Este es el color exacto del logo para el escenario.",
  },
};

/**
 * Los dos botones del cliente (decisión 147): «Escribir» y «Comentar / adjuntar». Cada pedido enciende una alerta
 * «Cliente pide» para la producción. En la vista previa del productor general se ven, pero no envían.
 */
export function PedirBarra({ eventId, preview }: { eventId: string; preview: boolean }) {
  const [open, setOpen] = useState<Kind | null>(null);
  return (
    <>
      <div className="pedir-barra">
        <div>
          <button type="button" className="pedir-boton" data-tipo="mensaje" onClick={() => setOpen("mensaje")}>
            <svg aria-hidden viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M4 5h16v11H9l-5 4z" strokeLinejoin="round" />
            </svg>
            Escribir
          </button>
          <button type="button" className="pedir-boton" data-tipo="referencia" onClick={() => setOpen("referencia")}>
            <svg aria-hidden viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M8 12.5l6.5-6.5a3 3 0 0 1 4.2 4.2l-8 8a5 5 0 0 1-7-7l7.5-7.5" strokeLinecap="round" />
            </svg>
            Comentar / adjuntar
          </button>
        </div>
      </div>
      {open && <Hoja eventId={eventId} kind={open} preview={preview} onClose={() => setOpen(null)} />}
    </>
  );
}

function Hoja({ eventId, kind, preview, onClose }: { eventId: string; kind: Kind; preview: boolean; onClose: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [body, setBody] = useState("");
  const [link, setLink] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const copy = COPY[kind];

  function send() {
    if (preview) {
      setMsg({ ok: false, text: "Vista previa: aquí el cliente envía. Tú no puedes pedir en su nombre." });
      return;
    }
    start(async () => {
      setMsg(null);
      try {
        let filePath: string | null = null;
        if (file) {
          if (file.size > MAX_CLIENT_FILE_BYTES) throw new Error("El archivo pesa más de 20 MB.");
          const supabase = getBrowserClient();
          if (!supabase) throw new Error("La app aún no está conectada.");
          setStatus("Subiendo el archivo…");
          filePath = clientFilePath(eventId, crypto.randomUUID(), file.name);
          const { error } = await supabase.storage
            .from("evidences")
            .upload(filePath, file, { contentType: file.type || "application/octet-stream", upsert: false });
          if (error) throw new Error(/row-level|policy|permission/i.test(error.message) ? "No se pudo subir: falta permiso." : `No se pudo subir: ${error.message}`);
        }
        setStatus("Enviando…");
        const res = await clientAskAction({ eventId, kind, body, filePath, fileName: file?.name ?? null, link: kind === "referencia" ? link : null });
        setStatus(null);
        if (!res.ok) {
          setMsg({ ok: false, text: res.error ?? "No se pudo enviar." });
          return;
        }
        setMsg({ ok: true, text: res.message ?? "Enviado." });
        setBody("");
        setLink("");
        setFile(null);
        if (fileRef.current) fileRef.current.value = "";
      } catch (e) {
        setStatus(null);
        setMsg({ ok: false, text: e instanceof Error ? e.message : "No se pudo enviar." });
      }
    });
  }

  return (
    <div className="hoja" role="dialog" aria-modal="true" aria-label={copy.title} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="hoja-titulo text-xl font-semibold">{copy.title}</p>
            <p className="mt-1 text-[15px] text-ink-muted">{copy.hint}</p>
          </div>
          <button type="button" onClick={onClose} className="min-h-11 min-w-11 rounded-full border border-line text-lg" aria-label="Cerrar">
            ×
          </button>
        </div>
        <label className="mt-4 block">
          <span className="sr-only">Tu mensaje</span>
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={4}
            maxLength={1000}
            placeholder={copy.placeholder}
            className="w-full rounded-2xl border border-line bg-surface-000 px-4 py-3 text-[17px] leading-snug"
          />
        </label>
        {kind === "referencia" && (
          <div className="mt-3 grid gap-3">
            <input ref={fileRef} type="file" className="hidden" accept="image/*,application/pdf,video/*,.doc,.docx,.ppt,.pptx,.xls,.xlsx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            <button type="button" onClick={() => fileRef.current?.click()} className="min-h-12 rounded-2xl border border-dashed border-line px-4 text-left text-[15px]">
              {file ? `📎 ${file.name}` : "＋ Adjuntar foto, arte o documento (hasta 20 MB)"}
            </button>
            <input
              type="url"
              inputMode="url"
              value={link}
              onChange={(e) => setLink(e.target.value)}
              placeholder="O pega un enlace (https://…)"
              className="min-h-12 w-full rounded-2xl border border-line bg-surface-000 px-4 text-[16px]"
            />
          </div>
        )}
        {msg && (
          <p role="status" className={`mt-3 text-[15px] ${msg.ok ? "text-ok" : "text-[#ffb19e]"}`}>
            {msg.text}
          </p>
        )}
        <button type="button" onClick={send} disabled={busy} className="pedir-boton mt-4 w-full" data-tipo="mensaje">
          {busy ? (status ?? "Enviando…") : "Enviar a la producción"}
        </button>
      </div>
    </div>
  );
}
