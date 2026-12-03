"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getBrowserClient } from "@/lib/supabase/browser";
import { MAX_EVIDENCE_BYTES, delegatedPath, sha256Hex } from "@mando/core/evidence";
import { formatDay, formatTime } from "@mando/core/time";
import { buttonPrimary, buttonSecondary, inputClass } from "@/components/operacion/ui";

type Item = {
  id: string;
  kind: "requirement" | "alert";
  title: string;
  detail: string | null;
  due_at: string | null;
  status: "pending" | "submitted" | "approved" | "rejected";
  file_name: string | null;
  review_note: string | null;
};
type View = {
  id: string;
  event_id: string;
  event_name: string;
  timezone: string;
  helper: string;
  producer: string;
  expires_at: string;
  expired: boolean;
  items: Item[];
};

const STATUS: Record<Item["status"], { text: string; tone: string }> = {
  pending: { text: "Falta subir", tone: "text-gold-300" },
  submitted: { text: "Enviado · por aprobar", tone: "text-ice-300" },
  approved: { text: "Aprobado", tone: "text-ok" },
  rejected: { text: "Corregir", tone: "text-[var(--naranja)]" },
};

function message(e: unknown): string {
  const m = e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e);
  if (/row-level security|policy/i.test(m)) return "El enlace ya no acepta archivos. Pide uno nuevo.";
  if (/fetch failed|network|Failed to fetch/i.test(m)) return "Sin conexión. Revisa la señal e intenta de nuevo.";
  return m || "Algo falló. Intenta de nuevo.";
}

function Task({ item, view, token, onDone }: { item: Item; view: View; token: string; onDone: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [note, setNote] = useState("");
  const [working, setWorking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const tz = view.timezone;
  const canSend = !view.expired && item.status !== "approved";

  async function send(file: File) {
    setError(null);
    try {
      if (file.size > MAX_EVIDENCE_BYTES) throw new Error("El archivo pesa más de 50 MB. Elige otro o mándalo en partes.");
      const supabase = getBrowserClient();
      if (!supabase) throw new Error("La app aún no está conectada.");
      setWorking("Subiendo…");
      const buffer = await file.arrayBuffer();
      const sha = await sha256Hex(buffer);
      const path = delegatedPath(view.event_id, view.id, crypto.randomUUID(), file.name);
      const up = await supabase.storage.from("evidences").upload(path, file, { contentType: file.type || undefined, upsert: false });
      if (up.error) throw up.error;
      setWorking("Entregando…");
      const { error: rpcError } = await supabase.rpc("delegation_submit", {
        p_token: token,
        p_item: item.id,
        p_file_path: path,
        p_file_name: file.name,
        p_sha256: sha,
        p_note: note || null,
      });
      if (rpcError) throw rpcError;
      setNote("");
      onDone();
    } catch (e) {
      setError(message(e));
    } finally {
      setWorking(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <li className="corte bg-surface-100 p-4">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 flex-1 font-display text-xl font-semibold leading-snug">{item.title}</p>
        <span className={`shrink-0 font-mono text-xs font-semibold uppercase tracking-wider ${STATUS[item.status].tone}`}>{STATUS[item.status].text}</span>
      </div>
      {item.due_at && (
        <p className="mt-1 text-sm text-ink-muted">
          Plazo: {formatDay(item.due_at, tz)} {formatTime(item.due_at, tz)}
        </p>
      )}
      {item.detail && <p className="mt-1 text-sm text-ink-muted">{item.detail}</p>}
      {item.status === "rejected" && item.review_note && (
        <p className="mt-2 border-l-2 border-[var(--naranja)] pl-3 font-medium">Te piden: «{item.review_note}»</p>
      )}
      {item.status === "submitted" && item.file_name && <p className="mt-2 text-sm text-ink-muted">Enviaste: {item.file_name}. Si te equivocaste, sube otro.</p>}
      {canSend && (
        <div className="mt-3">
          <label htmlFor={`nota-${item.id}`} className="sr-only">
            Nota para {view.producer}
          </label>
          <input
            id={`nota-${item.id}`}
            value={note}
            maxLength={1000}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Nota opcional (ej. vence en marzo)"
            className={inputClass}
          />
          <input
            ref={fileRef}
            type="file"
            accept="image/*,application/pdf,.pdf,.doc,.docx,.xls,.xlsx"
            className="sr-only"
            aria-label={`Archivo para ${item.title}`}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void send(f);
            }}
          />
          <button
            type="button"
            disabled={Boolean(working)}
            onClick={() => fileRef.current?.click()}
            className={`${item.status === "pending" || item.status === "rejected" ? buttonPrimary : buttonSecondary} mt-2 w-full`}
          >
            {working ?? (item.status === "pending" ? "Subir foto o archivo" : "Subir otro archivo")}
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-3 border border-critical/40 bg-critical/10 px-3 py-2 text-sm">
          {error}
        </p>
      )}
    </li>
  );
}

/** El tramitador ve solo sus tareas, sube cada archivo y queda «por aprobar» del productor. */
export function Tramitador({ token }: { token: string }) {
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const supabase = getBrowserClient();
    if (!supabase) return setError("La app aún no está conectada.");
    const { data, error: rpcError } = await supabase.rpc("delegation_view", { p_token: token });
    if (rpcError) return setError(/no existe|anulado/i.test(rpcError.message) ? rpcError.message : message(rpcError));
    setView(data as View);
  }, [token]);

  useEffect(() => {
    // Primera carga al abrir el enlace.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  if (error) {
    return (
      <section>
        <p className="font-mono text-xs uppercase tracking-[0.16em] text-gold-300">Encargo</p>
        <h1 className="mt-3 font-display text-3xl font-bold leading-tight">{error}</h1>
        <p className="mt-3 text-ink-muted">Pídele un enlace nuevo a quien te lo mandó.</p>
      </section>
    );
  }
  if (!view) return <p className="text-ink-muted">Abriendo tu encargo…</p>;

  const left = view.items.filter((i) => i.status === "pending" || i.status === "rejected").length;
  const tz = view.timezone;
  return (
    <section>
      <p className="font-mono text-xs uppercase tracking-[0.16em] text-gold-300">Encargo de {view.producer}</p>
      <h1 className="mt-3 font-display text-4xl font-bold leading-[1.02]">Hola, {view.helper.split(" ")[0]}.</h1>
      <p className="mt-3 text-lg text-ink-muted">
        Para «{view.event_name}». {left > 0 ? `Te ${left === 1 ? "falta 1 tarea" : `faltan ${left} tareas`}.` : "Ya enviaste todo."}
      </p>
      <p className={`mt-2 font-mono text-sm ${view.expired ? "text-critical" : "text-ink-muted"}`}>
        {view.expired ? "Este enlace venció." : `El enlace vale hasta el ${formatDay(view.expires_at, tz)} a las ${formatTime(view.expires_at, tz)}.`}
      </p>
      <ul className="mt-5 grid gap-3">
        {view.items.map((i) => (
          <Task key={i.id} item={i} view={view} token={token} onDone={load} />
        ))}
      </ul>
      <p className="mt-6 text-sm text-ink-muted">
        Cada archivo queda con su hora y su huella digital. {view.producer} lo revisa y lo aprueba; si falta algo, aquí verás qué corregir.
      </p>
      <button type="button" onClick={() => void load()} className={`${buttonSecondary} mt-4 w-full`}>
        Ver si ya lo aprobaron
      </button>
    </section>
  );
}
