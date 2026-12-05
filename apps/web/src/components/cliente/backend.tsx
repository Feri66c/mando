"use client";

import { useState, useTransition } from "react";
import { setClientHeadlineAction, setClientPickAction } from "@/app/actions/cliente";

/** Barra de la vista previa: el productor general ve exactamente lo del cliente y ajusta la frase de portada. */
export function VistaPreviaBarra({ eventId, headline, auto }: { eventId: string; headline: string | null; auto: string }) {
  const [text, setText] = useState(headline ?? "");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, start] = useTransition();
  return (
    <div className="tarjeta mx-auto mt-3 max-w-2xl" style={{ borderColor: "color-mix(in srgb, var(--acento) 55%, transparent)" }}>
      <p className="vitrina-kicker">Vista previa · así lo ve tu cliente</p>
      <p className="mt-1 text-[15px] text-ink-muted">
        Solo tú ves esta franja. El productor no ve esta pantalla. Marca fotos y entradas con «Para el cliente» en Evidencias y Bitácora.
      </p>
      <label className="mt-3 block text-sm font-semibold" htmlFor="frase-cliente">
        Frase de la portada
      </label>
      <div className="mt-1 flex gap-2">
        <input
          id="frase-cliente"
          value={text}
          maxLength={140}
          onChange={(e) => setText(e.target.value)}
          placeholder={auto}
          className="min-h-11 min-w-0 flex-1 rounded-full border border-line bg-surface-000 px-4 text-[15px]"
        />
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            start(async () => {
              const r = await setClientHeadlineAction(eventId, text);
              setMsg({ ok: r.ok, text: r.ok ? (r.message ?? "Listo.") : (r.error ?? "No se pudo guardar.") });
            })
          }
          className="min-h-11 shrink-0 rounded-full bg-gold-500 px-4 text-sm font-semibold text-navy-950"
        >
          Guardar
        </button>
      </div>
      <p className="mt-1 text-xs text-ink-muted">Vacía, MANDO la arma sola con el avance.</p>
      {msg && <p className={`mt-1 text-sm ${msg.ok ? "text-ok" : "text-[#ffb19e]"}`}>{msg.text}</p>}
    </div>
  );
}

/**
 * Interruptor «Para el cliente» (solo el productor general). Para fotos, además «antes» / «después» del montaje
 * y un texto corto que lee el cliente.
 */
export function ParaElCliente({
  eventId,
  kind,
  refId,
  shown,
  stage = null,
  photo = false,
}: {
  eventId: string;
  kind: "evidence" | "log";
  refId: string;
  shown: boolean;
  stage?: "antes" | "despues" | null;
  photo?: boolean;
}) {
  const [on, setOn] = useState(shown);
  const [st, setSt] = useState<"antes" | "despues" | null>(stage);
  const [err, setErr] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const save = (next: boolean, nextStage: "antes" | "despues" | null) =>
    start(async () => {
      const prev = { on, st };
      setOn(next);
      setSt(nextStage);
      const r = await setClientPickAction({ eventId, kind, ref: refId, on: next, stage: next ? nextStage : null });
      if (!r.ok) {
        setOn(prev.on);
        setSt(prev.st);
        setErr(r.error);
      } else setErr(null);
    });
  return (
    <div className="mt-1">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        disabled={busy}
        onClick={() => save(!on, st)}
        className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-semibold ${on ? "border-ok text-ok" : "border-line text-ink-muted"}`}
      >
        <span aria-hidden className={`size-2 rounded-full ${on ? "bg-ok" : "bg-ink-muted/50"}`} />
        {on ? "Para el cliente" : "Mostrar al cliente"}
      </button>
      {photo && on && (
        <span className="ml-1 inline-flex gap-1">
          {(["antes", "despues"] as const).map((s) => (
            <button
              key={s}
              type="button"
              disabled={busy}
              aria-pressed={st === s}
              onClick={() => save(true, st === s ? null : s)}
              className={`min-h-8 rounded-full border px-2 text-[11px] ${st === s ? "border-gold-300 text-gold-300" : "border-line text-ink-muted"}`}
            >
              {s === "antes" ? "Antes" : "Después"}
            </button>
          ))}
        </span>
      )}
      {err && <p className="mt-1 text-[11px] text-[#ffb19e]">{err}</p>}
    </div>
  );
}
