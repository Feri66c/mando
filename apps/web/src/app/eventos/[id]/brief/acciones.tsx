"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ackBrief, raiseBriefDoubt } from "@/app/actions/brief";
import { playTap } from "@/components/operacion/pieza";
import { buttonPrimary, buttonSecondary, inputClass } from "@/components/operacion/ui";

/** Confirmar que se leyó la versión actual del brief o dejar una duda. Lo mismo que en la bienvenida. */
export function BriefActions({ eventId, acked, doubtOpen }: { eventId: string; acked: boolean; doubtOpen: boolean }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [question, setQuestion] = useState("");
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, start] = useTransition();

  function ack() {
    playTap("up");
    setNote(null);
    start(async () => {
      const r = await ackBrief(eventId);
      if (!r.ok) return setNote({ ok: false, text: r.error ?? "No se pudo registrar. Intenta de nuevo." });
      setNote({ ok: true, text: "Listo: quedó registrado que leíste esta versión del brief." });
      router.refresh();
    });
  }

  function send() {
    playTap("up");
    setNote(null);
    start(async () => {
      const r = await raiseBriefDoubt(eventId, question);
      if (!r.ok) return setNote({ ok: false, text: r.error ?? "No se pudo enviar. Intenta de nuevo." });
      setAsking(false);
      setQuestion("");
      setNote({ ok: true, text: "Tu duda le llegó al backend. Te avisamos cuando responda." });
      router.refresh();
    });
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {!acked && (
          <button type="button" className={`${buttonPrimary} boton-vivo`} disabled={busy} onClick={ack}>
            Leí el brief, estoy enterado
          </button>
        )}
        {!doubtOpen && !asking && (
          <button type="button" className={buttonSecondary} disabled={busy} onClick={() => setAsking(true)}>
            Tengo una duda o algo no coincide
          </button>
        )}
      </div>
      {asking && (
        <div className="space-y-2">
          <textarea
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            maxLength={1000}
            rows={3}
            className={inputClass}
            placeholder="Cuenta qué no coincide con lo que sabías o qué falta."
            aria-label="Tu duda sobre el brief"
          />
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonPrimary} disabled={busy || !question.trim()} onClick={send}>
              {busy ? "Enviando…" : "Enviar la duda"}
            </button>
            <button type="button" className={buttonSecondary} disabled={busy} onClick={() => setAsking(false)}>
              Cancelar
            </button>
          </div>
        </div>
      )}
      {note && (
        <p role={note.ok ? "status" : "alert"} className={`text-sm ${note.ok ? "text-ok" : "text-[#ff6f86]"}`}>
          {note.text}
        </p>
      )}
    </div>
  );
}
